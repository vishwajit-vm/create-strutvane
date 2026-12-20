/**
 * The step runner: runs the setup steps in order, shows progress, saves `.strutvane/local/setup.json`
 * after every change, offers recovery on failure, and resumes where an earlier run stopped.
 *
 * Rules:
 * - a `done` step never runs again (resume continues after it);
 * - a step whose `needs` are not all done waits (stays `pending`) and says what it waits for;
 * - in CI mode (no recoverer) the first failure stops the run; the rest stays `pending`;
 * - interactively the user picks Retry / Use SQLite / Skip / Stop (see recovery.ts);
 * - the state is saved after every step, so a crash or Ctrl+C loses at most the running step.
 *
 * @module
 */

import type { Answers, ProjectOptions } from '../options.ts'
import { teamsNote } from '../options.ts'
import { printableLine } from '../printable.ts'
import { jsonPath, shellWord } from '../project-target.ts'
import type { Reporter } from '../reporter.ts'
import { projectOptions, type SetupState, STEP_IDS, type StepId, withStep } from '../setup-state.ts'
import { databaseStep } from './database.ts'
import { gitStep } from './git.ts'
import { installStep } from './install.ts'
import { migrateStep } from './migrate.ts'
import { portsStep } from './ports.ts'
import type { Recoverer } from './recovery.ts'
import { secretsStep } from './secrets.ts'
import { switchToSqlite, useOwnServer } from './sqlite-fallback.ts'
import {
  failed,
  type ShowOnce,
  type Step,
  type StepContext,
  type StepFailure,
  type StepOutcome,
} from './types.ts'

/**
 * The setup steps after "files", in order. "database" comes before "install" because in Docker
 * mode npm runs inside the app container, which "database" starts.
 *
 * @example
 * SETUP_STEPS.map((s) => s.id) // ['secrets', 'ports', 'database', 'install', 'migrate', 'git']
 */
export const SETUP_STEPS: readonly Step[] = [
  secretsStep,
  portsStep,
  databaseStep,
  installStep,
  migrateStep,
  gitStep,
]

/**
 * The steps in the order these options need: Docker mode starts the containers before npm runs in
 * them; without Docker, npm installs first, because checking your own server (and creating its
 * database) uses the app's own driver.
 *
 * @example
 * stepsFor({ ...options, docker: false }).map((s) => s.id) // ['secrets', 'ports', 'install', 'database', 'migrate', 'git']
 */
export function stepsFor(options: ProjectOptions): readonly Step[] {
  return options.docker
    ? SETUP_STEPS
    : [secretsStep, portsStep, installStep, databaseStep, migrateStep, gitStep]
}

/** The connection answers the user gave for their own server (secrets included, never saved). */
export type ConnectionAnswers = Pick<
  Answers,
  | 'dbHost'
  | 'dbPort'
  | 'dbName'
  | 'dbUser'
  | 'dbPassword'
  | 'dbUrl'
  | 'dbSocket'
  | 'dbSslMode'
  | 'dbSslCa'
>

/** What the runner needs from its caller. */
export interface RunnerSettings {
  readonly directory: string
  readonly reporter: Reporter
  /** Builds the step context for the current options (they can change after "Use SQLite"). */
  readonly context: (options: ProjectOptions) => StepContext
  /** Asks what to do after a failure; `undefined` in CI mode (stop at the first failure). */
  readonly recover: Recoverer | undefined
  /** Persists the state (tests keep it in memory). */
  readonly save: (state: SetupState) => void
  /** Timestamps for the state file. */
  readonly now: () => Date
  /** The steps to run (tests may pass fakes). Default: {@link stepsFor} the starting options. */
  readonly steps?: readonly Step[]
  /**
   * Asks for your own database server's details (interactive only), for "Use my own database
   * server" after a Docker problem and "Change the connection details" after a refused login.
   */
  readonly askConnection?: (options: ProjectOptions) => Promise<ConnectionAnswers | undefined>
}

/**
 * How the run ended.
 *
 * @example
 * if (!result.complete) reporter.warn(`Unfinished: ${result.unfinished.join(', ')}`)
 */
export interface RunResult {
  readonly state: SetupState
  /** Every step is done. */
  readonly complete: boolean
  /** Steps not done, in order. */
  readonly unfinished: readonly StepId[]
  /** Values to show once at the end (never saved): the new admin's one-time password. */
  readonly showOnce: readonly ShowOnce[]
}

/**
 * Run every step that is not done yet.
 *
 * @example
 * const result = await runSteps(state, settings)
 * process.exitCode = result.complete ? EXIT.ok : EXIT.incomplete
 */
export async function runSteps(initial: SetupState, settings: RunnerSettings): Promise<RunResult> {
  let state = initial
  const showOnce: ShowOnce[] = []
  const record = (id: StepId, status: 'pending' | 'done' | 'failed' | 'skipped', note?: string) => {
    const at = settings.now().toISOString()
    state = withStep(state, id, note === undefined ? { status, at } : { status, at, note })
    settings.save(state)
  }

  const steps = settings.steps ?? stepsFor(projectOptions(state, settings.directory))
  // Steps the options did not ask for (git with --no-git) count as done up front, so a run that
  // stops early never lists them as "not done".
  for (const step of steps) {
    if (
      state.steps[step.id].status !== 'done' &&
      !step.applies(projectOptions(state, settings.directory))
    ) {
      record(step.id, 'done', 'not chosen')
    }
  }

  // The first pass runs every step in order. Switching from Docker to your own server inside the
  // database step sends that step back to "pending" until npm has installed the app's driver; a
  // second pass then runs exactly the steps still pending (never one the user chose to skip).
  const index = (id: StepId) => steps.findIndex((candidate) => candidate.id === id)
  let stopped = false
  let requeued = false
  for (let pass = 0; pass < 2 && !stopped; pass += 1) {
    if (pass === 1 && !requeued) break
    for (const step of steps) {
      let status = state.steps[step.id].status
      const again =
        pass === 0 && step.everyRun?.(projectOptions(state, settings.directory)) === true
      if (status === 'done' && !again && pass === 0) {
        // A recorded "done" is checked, not trusted, when its result can vanish (I-05).
        const undone = await undoneSince(step, state, settings)
        if (undone !== undefined) {
          settings.reporter.warn(undone)
          record(step.id, 'pending', undone)
          status = 'pending'
        }
      }
      if ((status === 'done' && !again) || (pass === 1 && status !== 'pending')) continue
      const waiting = step
        .needs(projectOptions(state, settings.directory))
        .filter((id) => state.steps[id].status !== 'done')
      if (waiting.length > 0) {
        // A step waiting only for a later step of this same pass will run in the next pass: quiet.
        const runsLater =
          pass === 0 && requeued && waiting.every((id) => index(id) > index(step.id))
        if (!runsLater)
          settings.reporter
            .step(step.title)
            .skipped(
              `${step.title}: waiting for ${waiting.join(', ')} (run npm run setup when fixed)`,
            )
        record(step.id, 'pending', `waiting for ${waiting.join(', ')}`)
        continue
      }
      const result = await runOne(
        step,
        settings,
        () => state,
        (next) => {
          state = next
          settings.save(state)
        },
        record,
        (value) => showOnce.push(value),
      )
      if (result === 'requeued') requeued = true
      if (result === 'stop') {
        stopped = true
        break
      }
    }
  }
  return summarise(state, showOnce)
}

/**
 * Run one step until it is done, skipped or the run stops. Returns `stop` to stop the whole run,
 * `requeued` when the step must wait for a later one (own server: the install), else `next`.
 * `getState`/`setState` let the SQLite fallback replace the options mid-step.
 */
async function runOne(
  step: Step,
  settings: RunnerSettings,
  getState: () => SetupState,
  setState: (state: SetupState) => void,
  record: (id: StepId, status: 'pending' | 'done' | 'failed' | 'skipped', note?: string) => void,
  remember: (value: ShowOnce) => void,
): Promise<'next' | 'stop' | 'requeued'> {
  // The same failure again after Retry means nothing changed (lead report 2026-12-13: Docker mode
  // offered Retry over and over with one error and no new hint). Count identical failures in a row.
  let previous: string | undefined
  let repeats = 0
  for (;;) {
    const progress = settings.reporter.step(step.title)
    const outcome = await runSafely(
      step,
      settings.context(projectOptions(getState(), settings.directory)),
    )
    if (outcome.status === 'done') {
      progress.done(outcome.message)
      if (outcome.showOnce !== undefined) remember(outcome.showOnce)
      record(step.id, 'done', outcome.message)
      return 'next'
    }
    if (outcome.status === 'skipped') {
      progress.skipped(outcome.reason)
      record(step.id, 'skipped', outcome.reason)
      return 'next'
    }
    progress.failed(outcome.failure.message)
    explain(settings.reporter, outcome.failure)
    const signature = failureSignature(outcome.failure)
    repeats = signature === previous ? repeats + 1 : 1
    previous = signature
    if (repeats > 1) {
      const logFile = settings.context(projectOptions(getState(), settings.directory)).logFile
      const installed = getState().steps.install.status === 'done'
      settings.reporter.warn(sameFailureMessage(repeats, logFile, settings.directory, installed))
    }
    if (settings.recover === undefined) {
      record(step.id, 'failed', `${outcome.failure.message} ${outcome.failure.hint}`)
      return 'stop' // CI mode: stop at the first failure
    }
    const choice = await settings.recover(outcome.failure, step, repeats)
    if (choice === 'retry') continue
    if (choice === 'sqlite') {
      setState(switchToSqlite(settings.directory, getState()))
      settings.reporter.info(
        'Switched to SQLite without Docker: .env now points at database/database.sqlite.',
      )
      const note = teamsNote(getState().options.teams, 'sqlite')
      if (note !== undefined) settings.reporter.info(note)
      continue
    }
    if (
      (choice === 'own-server' || choice === 'edit-connection') &&
      settings.askConnection !== undefined
    ) {
      const details = await settings.askConnection(projectOptions(getState(), settings.directory))
      if (details === undefined) {
        record(step.id, 'failed', outcome.failure.message)
        return 'stop' // cancelled while typing the details
      }
      setState(useOwnServer(settings.directory, getState(), details))
      settings.reporter.info(
        'Using your own database server: .env now holds its connection details (and only .env holds the password).',
      )
      // Without Docker the app's driver is installed first; the database step comes back after it.
      if (getState().steps.install.status !== 'done') {
        record(
          step.id,
          'pending',
          'waiting for install (your own server is checked with the app driver)',
        )
        return 'requeued'
      }
      continue
    }
    if (choice === 'skip') {
      record(step.id, 'skipped', outcome.failure.message)
      return 'next'
    }
    record(step.id, 'failed', outcome.failure.message)
    return 'stop'
  }
}

/**
 * Why a step recorded `done` is not done any more ({@link Step.stillDone}), or `undefined`. Only
 * asked when the step's needs are done (in Docker mode the containers then run); a check that
 * throws counts as "not done", so the step simply runs again.
 */
async function undoneSince(
  step: Step,
  state: SetupState,
  settings: RunnerSettings,
): Promise<string | undefined> {
  if (step.stillDone === undefined) return undefined
  const options = projectOptions(state, settings.directory)
  if (step.needs(options).some((id) => state.steps[id].status !== 'done')) return undefined
  try {
    return await step.stillDone(settings.context(options))
  } catch (error) {
    return `${step.title}: its earlier result could not be checked (${printableLine(error instanceof Error ? error.message : String(error))}), so it runs again.`
  }
}

/** Run a step, turning an unexpected exception into a readable failure instead of a crash. */
async function runSafely(step: Step, context: StepContext): Promise<StepOutcome> {
  try {
    return await step.run(context)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    // failed() prints the message through printableLine: an exception's text can quote a
    // program's output.
    return failed(
      'command-failed',
      `${step.title} stopped unexpectedly: ${message}`,
      `Please report this with the log at ${context.logFile}. Then run: npm run setup`,
    )
  }
}

/** What makes two failures "the same": kind, message, hint and evidence. */
function failureSignature(failure: StepFailure): string {
  return JSON.stringify([failure.kind, failure.message, failure.hint, failure.details ?? []])
}

/**
 * Said plainly when a retried step failed exactly as before: retrying again without a change
 * gives the same result, so point at the full log and at `node strut doctor`, which checks the
 * app's configuration, database and services and says what to fix.
 *
 * @example
 * sameFailureMessage(2, '/app/.strutvane/local/setup.log', '/app', true)
 * // 'The same error happened again (2 times in a row): nothing changed since the last try. ...'
 *
 * @param installed - the app's dependencies are installed, so `node strut doctor` can run now;
 *   otherwise the message says it works once they are.
 */
export function sameFailureMessage(
  repeats: number,
  logFile: string,
  directory: string,
  installed: boolean,
): string {
  const when = installed ? '' : ' (once npm has installed the dependencies)'
  return [
    `The same error happened again (${repeats} times in a row): nothing changed since the last try, so Retry alone will fail the same way.`,
    `Read the full log: ${logFile}`,
    `Check the app${when}: ${doctorIn(directory)}`,
  ].join(' ')
}

/**
 * `node strut doctor` in `directory` (absolute): after a `cd` that is one literal word in
 * PowerShell, Git Bash and POSIX shells, or, for a folder name no quoting keeps literal, the
 * folder in JSON to open by hand (project-target.ts `shellWord`).
 */
function doctorIn(directory: string): string {
  const word = shellWord(directory)
  return word === undefined
    ? `open the folder ${jsonPath(directory)} and run node strut doctor there`
    : `cd ${word}; node strut doctor`
}

/** Print the hint and the evidence under a failed step. */
function explain(reporter: Reporter, failure: StepFailure): void {
  for (const line of failure.details ?? []) reporter.info(`  ${line}`)
  reporter.warn(failure.hint)
}

/** Which steps are not done. */
function summarise(state: SetupState, showOnce: readonly ShowOnce[]): RunResult {
  const unfinished = STEP_IDS.filter((id) => state.steps[id].status !== 'done')
  return { state, complete: unfinished.length === 0, unfinished, showOnce }
}
