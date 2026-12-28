/**
 * TEST ONLY. A Node preload (`--import`, through `NODE_OPTIONS`) that labels every Docker
 * Compose stack a test run's child processes start: the installer (`src/cli.ts`) and the
 * generated app's `strut.js`. Nothing shipped changes: the installer still writes and runs the
 * compose file users get; this hook adds one more `-f <override>` to each `docker compose … -f …`
 * call, and that override only puts labels (`test-stacks.ts` {@link testLabels}) on every
 * service, network and volume. Compose merges labels, so the stack is otherwise identical.
 *
 * Active only when {@link RUN_ID_ENV} holds a valid run id; otherwise it changes nothing.
 * Why a preload and not a fake `docker` program: the installer runs programs without a shell and
 * only real executables (`spawn.ts`), so on Windows a wrapper script cannot stand in for docker.
 *
 * How: `child_process.spawn` / `spawnSync` are replaced on the module object, and
 * `syncBuiltinESMExports()` makes `import { spawn } from 'node:child_process'` see the
 * replacement too. The override file is made from `docker compose … config --format json` (the
 * real, resolved model: every service, network and volume name) and cached per input.
 *
 * Failure: when the model cannot be read (`config` fails), the call runs unchanged, and the
 * real command then fails or succeeds exactly as it would have; the stack is still removed by
 * name in the test's `afterAll`.
 *
 * @module
 */
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire, syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import {
  composeCall,
  composeOverride,
  isRunId,
  LABELS_FOLDER,
  RUN_ID_ENV,
  testLabels,
  withOverride,
} from './test-stacks.ts'

/** The CommonJS module object: the one `import { spawn }` bindings are synced from. */
const childProcess: typeof import('node:child_process') = createRequire(import.meta.url)(
  'node:child_process',
)
const originalSpawnSync = childProcess.spawnSync
const runId = process.env[RUN_ID_ENV]

/** Override files made in this process, by input hash. */
const made = new Map<string, string>()

/** Is `command` the docker CLI (`docker`, `/usr/bin/docker`, `C:\…\docker.exe`)? */
function isDocker(command: unknown): command is string {
  return typeof command === 'string' && /^docker(?:\.exe)?$/i.test(basename(command))
}

/** A file's text, or '' when it cannot be read (the hash then only changes less often). */
function readOrEmpty(path: string): string {
  try {
    return readFileSync(path, 'utf8')
  } catch {
    return ''
  }
}

/** The options object of a spawn call (third argument, or second when no args were given). */
function optionsOf(params: readonly unknown[]): { cwd?: unknown; env?: unknown } {
  const candidate = params[2]
  return typeof candidate === 'object' && candidate !== null ? candidate : {}
}

/**
 * The label override for this compose call, written once per input; `undefined` when the
 * resolved model cannot be read.
 */
function overrideFor(
  id: string,
  command: string,
  args: readonly string[],
  options: { cwd?: unknown; env?: unknown },
): string | undefined {
  const call = composeCall(args)
  if (call === undefined) return undefined
  const cwd = typeof options.cwd === 'string' ? options.cwd : process.cwd()
  const files = call.files.map((file) => (isAbsolute(file) ? file : resolve(cwd, file)))
  const first = files[0]
  if (first === undefined) return undefined
  const envFiles = call.globals.flatMap((arg, index) =>
    arg === '--env-file' ? [resolve(cwd, call.globals[index + 1] ?? '')] : [],
  )
  const key = createHash('sha256')
    .update(JSON.stringify([id, cwd, call.globals, ...[...files, ...envFiles].map(readOrEmpty)]))
    .digest('hex')
    .slice(0, 32)
  const known = made.get(key)
  if (known !== undefined) return known
  const env =
    typeof options.env === 'object' && options.env !== null
      ? (options.env as NodeJS.ProcessEnv)
      : process.env
  const config = originalSpawnSync(
    command,
    ['compose', ...call.globals, 'config', '--format', 'json'],
    { cwd, env, encoding: 'utf8', timeout: 120_000, windowsHide: true },
  )
  if (config.status !== 0) return undefined
  let model: unknown
  try {
    model = JSON.parse(config.stdout)
  } catch {
    return undefined
  }
  // The Compose working folder (the first file's folder): gone once the project folder is.
  const override = composeOverride(model, testLabels(id, dirname(first)))
  if (override === undefined) return undefined
  const folder = join(tmpdir(), LABELS_FOLDER)
  mkdirSync(folder, { recursive: true })
  const path = join(folder, `${key}.json`)
  writeFileSync(path, `${JSON.stringify(override, null, 2)}\n`)
  made.set(key, path)
  return path
}

/** The spawn arguments with the label override added to a `docker compose … -f …` call. */
function labelled(id: string, params: readonly unknown[]): unknown[] {
  const [command, args] = params
  if (!isDocker(command) || !Array.isArray(args)) return [...params]
  const strings = args.filter((arg): arg is string => typeof arg === 'string')
  if (strings.length !== args.length || composeCall(strings) === undefined) return [...params]
  const path = overrideFor(id, command, strings, optionsOf(params))
  if (path === undefined) return [...params]
  return [command, withOverride(strings, path), ...params.slice(2)]
}

/** Wrap one child_process function so its docker compose calls are labelled. */
function wrap(id: string, name: 'spawn' | 'spawnSync'): void {
  const original: unknown = childProcess[name]
  if (typeof original !== 'function') return
  const replacement = function (this: unknown, ...params: unknown[]): unknown {
    return Reflect.apply(original, this, labelled(id, params))
  }
  Reflect.set(childProcess, name, replacement)
}

if (isRunId(runId)) {
  wrap(runId, 'spawn')
  wrap(runId, 'spawnSync')
  syncBuiltinESMExports()
}
