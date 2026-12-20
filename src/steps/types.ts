/**
 * The contract every setup step follows, so the runner can show progress, save state, offer
 * recovery and resume, without knowing what any step does.
 *
 * @module
 */
import type { ProjectOptions } from '../options.ts'
import type { PortProbe } from '../ports.ts'
import { printableLine } from '../printable.ts'
import type { Prompter } from '../prompter.ts'
import type { Reporter } from '../reporter.ts'
import type { StepId } from '../setup-state.ts'
import type { Spawner } from '../spawn.ts'

/**
 * What kind of failure happened. The kind decides which recovery choices the user gets:
 * - `docker-missing` / `docker-stopped` → Use my own database server / Start or install Docker /
 *   Use SQLite / Retry / Skip / Stop (Docker is never required)
 * - `database-connection`: your own server refused or did not answer → Change the connection
 *   details / Retry / Skip / Stop
 * - `database-sql`: an administrator must run the printed SQL first → Retry / Skip / Stop
 * - `install-failed`, `database-unreachable`, `git-identity`, `command-failed` → Retry / Skip / Stop
 */
export type FailureKind =
  | 'docker-missing'
  | 'docker-stopped'
  | 'install-failed'
  | 'database-unreachable'
  | 'database-connection'
  | 'database-sql'
  | 'git-identity'
  | 'command-failed'

/**
 * A failure, explained for people: what went wrong, how to fix it, and the evidence.
 *
 * @example
 * { kind: 'docker-stopped', message: 'Docker is installed but not running.',
 *   hint: 'Start Docker Desktop, then choose Retry.' }
 */
export interface StepFailure {
  readonly kind: FailureKind
  /** What went wrong, in one sentence. */
  readonly message: string
  /** What to do about it. */
  readonly hint: string
  /** The last lines of the command's output, when they help. */
  readonly details?: readonly string[]
}

/**
 * A value to show the user exactly once at the end (the first admin's one-time password). It is
 * never saved to setup.json or written to the log.
 *
 * @example
 * { label: 'Password', value: 'q7Vd-3kPz-Xm2c-8RtL' }
 */
export interface ShowOnce {
  readonly label: string
  readonly value: string
}

/**
 * How a step ended.
 *
 * @example
 * return { status: 'done', message: 'Dependencies installed with npm (added 1 package)' }
 */
export type StepOutcome =
  | { readonly status: 'done'; readonly message: string; readonly showOnce?: ShowOnce }
  | { readonly status: 'skipped'; readonly reason: string }
  | { readonly status: 'failed'; readonly failure: StepFailure }

/**
 * Everything a step may use. All outside effects (programs, ports, clock) come through here, so
 * tests replace them with fakes.
 */
export interface StepContext {
  /** The project folder (absolute). */
  readonly directory: string
  /** The current options (they can change mid-run, e.g. after "Use SQLite instead"). */
  readonly options: ProjectOptions
  readonly spawn: Spawner
  /** The node executable that runs us; npm and `strut.js` run with it. */
  readonly execPath: string
  /** npm's `npm-cli.js` (throws NpmNotFoundError when npm is missing). */
  readonly npmCli: () => string
  /** The container CLI (`docker`, or `STRUT_CONTAINER_CLI`). */
  readonly dockerCommand: string
  readonly isPortFree: PortProbe
  /** The setup log every command appends to (`.strutvane/local/logs/setup-<time>.log`). */
  readonly logFile: string
  readonly sleep: (ms: number) => Promise<void>
  readonly reporter: Reporter
  readonly generateSecret: () => string
  readonly generatePassword: () => string
  /**
   * A first-admin password the user typed (masked, or STRUT_ADMIN_PASSWORD in CI). Memory only:
   * never in a file. `undefined` = generate one. A resumed setup never has it (it was not saved),
   * so it falls back to a generated password, shown once.
   */
  readonly typedAdminPassword: string | undefined
  /** The host user on Linux (the app container runs as this user); `undefined` elsewhere. */
  readonly hostUser: { readonly uid: number; readonly gid: number } | undefined
  /**
   * A number in [0, 1) for spreading retries (port moves after a race). Default `Math.random`;
   * tests pass a fixed one.
   */
  readonly random?: () => number
  /** TCP probe of your own database server (tests fake it). Default: a real connect, 3 s at most. */
  readonly probeServer?: (
    host: string,
    port: number,
  ) => Promise<'ok' | 'refused' | 'not-found' | 'timeout' | 'other'>
  /**
   * Questions a step may ask mid-setup (leftover Docker data: remove, rename or stop). Present
   * only in an interactive terminal; without it a step takes its non-interactive path, which
   * never deletes anything.
   */
  readonly prompter?: Prompter
}

/**
 * One setup step.
 *
 * @example
 * const step: Step = { id: 'install', title: 'Installing dependencies with npm', needs: () => ['files'],
 *   applies: () => true, run: async (context) => ({ status: 'done', message: '...' }) }
 */
export interface Step {
  readonly id: StepId
  /** Shown while the step runs, e.g. "Installing dependencies with npm". */
  readonly title: string
  /** Steps that must be done first (they can depend on the mode); otherwise this one waits. */
  readonly needs: (options: ProjectOptions) => readonly StepId[]
  /** `false` when the options do not ask for this step (e.g. git with `--no-git`). */
  readonly applies: (options: ProjectOptions) => boolean
  /**
   * `true` when the step must run on every setup, even after it was done once, because what it
   * ensures can be undone outside setup (Docker mode: `node strut services:down` stops the
   * containers, acceptance D-08). Such a step must be idempotent. Default: run once.
   */
  readonly everyRun?: (options: ProjectOptions) => boolean
  /**
   * For a step recorded `done` whose result can vanish outside setup (acceptance I-05: the lead
   * removed the `node_modules` volume, and `npm run setup` trusted setup.json, skipped the install
   * and failed in the next step). Called on a resumed run, once the step's `needs` are done (so
   * the containers run), before the step would be skipped: `undefined` = still done; a sentence =
   * why it is not, said to the user, and the step runs again. Cheap and read-only; an answer it
   * cannot get must not count as "still done" unless re-running could harm (see each step).
   */
  readonly stillDone?: (context: StepContext) => Promise<string | undefined>
  readonly run: (context: StepContext) => Promise<StepOutcome>
}

/**
 * Build a failed outcome in one line.
 *
 * @example
 * return failed('docker-missing', 'Docker is not installed.', 'Install Docker Desktop, or use SQLite.')
 *
 * Message, hint and each line of details go through `printableLine` (printable.ts): no escape
 * sequences, control or bidi characters, one line each.
 */
export function failed(
  kind: FailureKind,
  message: string,
  hint: string,
  details?: readonly string[],
): StepOutcome {
  // Every failure is printed, and its text often comes from programs setup ran (driver messages,
  // the framework's hints, the last lines of a log): made safe for the terminal here, once.
  const text = { kind, message: printableLine(message), hint: printableLine(hint) }
  const failure: StepFailure =
    details === undefined ? text : { ...text, details: details.map(printableLine) }
  return { status: 'failed', failure }
}

/**
 * The end of a failure hint: "choose Retry" only when someone can choose (an interactive
 * terminal, where the recovery menu is shown); with `--yes`, in CI or without a terminal there
 * is no menu, so the hint names the command that continues (acceptance B-15).
 *
 * @example
 * retryHint(context, 'Fix it') // 'Fix it, then choose Retry. Later: npm run setup.' (terminal)
 * retryHint(context, 'Fix it') // 'Fix it, then run: npm run setup' (--yes, CI)
 */
export function retryHint(context: Pick<StepContext, 'prompter'>, fix: string): string {
  return context.prompter === undefined
    ? `${fix}, then run: npm run setup`
    : `${fix}, then choose Retry. Later: npm run setup.`
}
