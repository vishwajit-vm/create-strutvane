/**
 * The Docker and file-system side of issue #26: find the resources these tests labelled, remove
 * one run's, sweep earlier runs' stale ones, and clean up when the process is stopped. The rules
 * (what may be removed) are the pure functions of `test-stacks.ts`; this file only runs them.
 *
 * Every removal goes through {@link removeResources}, which removes only resources whose
 * inspected labels carry the test label: an id from anywhere else is never passed to
 * `docker … rm`.
 *
 * @module
 */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  type DockerResource,
  inspectArgs,
  isRunId,
  isTestResource,
  listArgs,
  newRunId,
  parseInspect,
  RESOURCE_KINDS,
  RUN_ID_ENV,
  type RunFolder,
  removalArgs,
  runResources,
  STALE_AFTER_MS,
  staleResources,
  staleRunFolders,
} from './test-stacks.ts'

/**
 * Where the real-Docker tests put their project folders: one folder per run, named by its run
 * id, holding a `run.json` with the start time. Only folders in here are ever deleted by the
 * sweep, and only run-id-named ones.
 */
export const RUNS_ROOT: string = join(tmpdir(), 'create-strutvane-e2e')

/** Run `docker` quietly; `undefined` when it is missing or fails. */
function docker(args: readonly string[], timeout = 120_000): string | undefined {
  const result = spawnSync('docker', [...args], {
    encoding: 'utf8',
    timeout,
    windowsHide: true,
    env: { ...process.env, DOCKER_CLI_HINTS: 'false' },
  })
  return result.status === 0 ? result.stdout : undefined
}

/**
 * Every Docker resource carrying the test label (containers, networks, volumes, images).
 * Empty when Docker is not installed or not running.
 *
 * @example
 * listTestResources().filter((resource) => resource.kind === 'network')
 */
export function listTestResources(): DockerResource[] {
  const resources: DockerResource[] = []
  for (const kind of RESOURCE_KINDS) {
    const ids = [...new Set((docker(listArgs(kind), 60_000) ?? '').split(/\s+/).filter(Boolean))]
    if (ids.length === 0) continue
    // Inspect again rather than trusting the list: the labels decide, not the filter.
    resources.push(...parseInspect(kind, docker(inspectArgs(kind, ids), 60_000) ?? '[]'))
  }
  return resources
}

/**
 * Remove these resources, in the order given, skipping any without the test label (fail
 * closed). Returns the ids Docker removed; a failed removal (already gone, still in use) is left
 * for the next sweep.
 *
 * @example
 * removeResources(runResources(listTestResources(), runId))
 */
export function removeResources(resources: readonly DockerResource[]): string[] {
  const removed: string[] = []
  for (const resource of resources) {
    if (!isTestResource(resource)) continue
    if (docker(removalArgs(resource)) !== undefined) removed.push(resource.id)
  }
  return removed
}

/**
 * Remove everything one run labelled. Used by `afterAll`, the signal handlers and the global
 * teardown; safe to call more than once.
 *
 * @example
 * removeRun('k3f-m2x9q1-ab12')
 */
export function removeRun(runId: string): string[] {
  if (!isRunId(runId)) return []
  return removeResources(runResources(listTestResources(), runId))
}

/** Settings for {@link sweepStale}; tests move the clock and the runs folder. */
export interface SweepSettings {
  readonly now?: number
  readonly maxAgeMs?: number
  readonly runsRoot?: string
  /**
   * Limit the resource sweep to these resources (on top of the stale rule, never instead of
   * it). Tests that move the clock use it to reach only the stacks they made.
   */
  readonly scope?: (resource: DockerResource) => boolean
}

/** What {@link sweepStale} removed. */
export interface SweepResult {
  readonly folders: readonly string[]
  readonly resources: readonly string[]
}

/** The run folders under `runsRoot`, with the start time each `run.json` records. */
function runFolders(runsRoot: string): RunFolder[] {
  if (!existsSync(runsRoot)) return []
  return readdirSync(runsRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => ({ name: entry.name, startedAt: startedAt(join(runsRoot, entry.name)) }))
}

/** The start time in a run folder's `run.json`, or `NaN`. */
function startedAt(folder: string): number {
  try {
    const record: unknown = JSON.parse(readFileSync(join(folder, 'run.json'), 'utf8'))
    if (typeof record === 'object' && record !== null && 'startedAt' in record) {
      const value = record.startedAt
      return typeof value === 'number' ? value : Number.NaN
    }
  } catch {
    // no record: keep the folder
  }
  return Number.NaN
}

/** Delete a folder, ignoring failures (a file still open, say): the next sweep tries again. */
function removeFolder(folder: string): boolean {
  try {
    rmSync(folder, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 })
    return !existsSync(folder)
  } catch {
    return false
  }
}

/**
 * The start-of-run sweep (global setup): delete earlier runs' folders older than `maxAgeMs`
 * (only run-id-named folders under `runsRoot`), then remove every labelled resource whose
 * folder is gone and that is older than `maxAgeMs` ({@link staleResources}). A run still going
 * elsewhere (another worktree) is younger than `maxAgeMs`, so neither its folder nor its
 * resources are touched; unlabelled resources never are.
 *
 * Why folders too: a run killed outright (no signal handler runs, e.g. a whole process tree
 * terminated on Windows) leaves its project folders behind, and the stale rule needs them gone.
 *
 * @example
 * sweepStale() // { folders: ['k3f-…'], resources: ['3fa9…', 's13-sqlite-…_node-modules'] }
 */
export function sweepStale(settings: SweepSettings = {}): SweepResult {
  const now = settings.now ?? Date.now()
  const maxAgeMs = settings.maxAgeMs ?? STALE_AFTER_MS
  const runsRoot = settings.runsRoot ?? RUNS_ROOT
  const folders = staleRunFolders(runFolders(runsRoot), now, maxAgeMs).filter((name) =>
    removeFolder(join(runsRoot, name)),
  )
  const scope = settings.scope ?? (() => true)
  const resources = removeResources(
    staleResources(listTestResources().filter(scope), now, existsSync, maxAgeMs),
  )
  return { folders, resources }
}

/**
 * This process's run id: the one handed down in {@link RUN_ID_ENV} (by the global setup, or a
 * parent), else a new one, which is then stored there so child processes share it.
 *
 * @example
 * const runId = currentRunId()
 */
export function currentRunId(): string {
  const given = process.env[RUN_ID_ENV]
  if (isRunId(given)) return given
  const fresh = newRunId(process.pid, Date.now(), Math.random)
  process.env[RUN_ID_ENV] = fresh
  return fresh
}

/**
 * The run's folder under `runsRoot`, created with its `run.json` on first use.
 *
 * @example
 * mkdtempSync(join(runFolder(runId), 's13-sqlite-'))
 */
export function runFolder(
  runId: string,
  runsRoot: string = RUNS_ROOT,
  now: number = Date.now(),
): string {
  if (!isRunId(runId)) throw new Error(`Not a test run id: ${JSON.stringify(runId)}`)
  const folder = join(runsRoot, runId)
  mkdirSync(folder, { recursive: true })
  const record = join(folder, 'run.json')
  if (!existsSync(record)) writeFileSync(record, `${JSON.stringify({ startedAt: now })}\n`)
  return folder
}

/** Delete a run's folder (end of the run). */
export function removeRunFolder(runId: string, runsRoot: string = RUNS_ROOT): void {
  if (isRunId(runId)) removeFolder(join(runsRoot, runId))
}

/** The preload that labels the stacks child processes start (`compose-label-hook.ts`). */
const LABEL_HOOK = new URL('./compose-label-hook.ts', import.meta.url).href

/**
 * Environment variables that make a child process (the installer, `node strut.js …`) label every
 * Compose stack it starts with this run's labels: the run id, and the label hook preloaded
 * through `NODE_OPTIONS` (added to any options already there, so it reaches grandchildren too).
 *
 * @example
 * spawnSync(process.execPath, [CLI, 'app', '--docker'], { env: { ...env, ...labelHookEnv(runId, env) } })
 */
export function labelHookEnv(
  runId: string,
  base: NodeJS.ProcessEnv = process.env,
): Record<string, string> {
  if (!isRunId(runId)) throw new Error(`Not a test run id: ${JSON.stringify(runId)}`)
  const existing = (base['NODE_OPTIONS'] ?? '').trim()
  const hook = `--import=${LABEL_HOOK}`
  return {
    [RUN_ID_ENV]: runId,
    NODE_OPTIONS: existing.includes(hook) ? existing : `${existing} ${hook}`.trim(),
  }
}

/** The signals a stopped test run receives. */
const SIGNALS: readonly NodeJS.Signals[] = ['SIGINT', 'SIGTERM', 'SIGHUP']

/**
 * Run `cleanup` once when the process is stopped (SIGINT, SIGTERM, SIGHUP), is about to exit
 * (`beforeExit`, `exit`), or when the returned function is called. After a signal, the signal
 * is raised again (`reraise`) when nothing else listens for it, so the process still stops the
 * way it would have; when someone else listens (Vitest does), they decide. `cleanup` must be
 * synchronous: `exit` handlers cannot wait.
 *
 * @param reraise - tests pass a fake instead of `process.kill`
 *
 * @example
 * const stop = onInterrupt(() => removeRun(runId))
 * afterAll(() => stop()) // cleans up now and removes the handlers
 */
export function onInterrupt(
  cleanup: () => void,
  reraise: (signal: NodeJS.Signals) => void = (signal) => process.kill(process.pid, signal),
): () => void {
  let done = false
  const runOnce = () => {
    if (done) return
    done = true
    try {
      cleanup()
    } catch {
      // Cleaning up must never turn a stop into a crash; the next run's sweep is the backstop.
    }
  }
  // One listener per signal, bound to its name: `process.emit(signal)` passes no argument.
  const listeners = SIGNALS.map((signal) => {
    const listener = () => {
      unregister()
      runOnce()
      if (process.listenerCount(signal) === 0) reraise(signal)
    }
    return [signal, listener] as const
  })
  const unregister = () => {
    for (const [signal, listener] of listeners) process.off(signal, listener)
    process.off('beforeExit', runOnce)
    process.off('exit', runOnce)
  }
  for (const [signal, listener] of listeners) process.on(signal, listener)
  process.on('beforeExit', runOnce)
  process.on('exit', runOnce)
  return () => {
    unregister()
    runOnce()
  }
}
