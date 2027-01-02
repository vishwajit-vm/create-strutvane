/**
 * The Redis answer to "Cache, queue and sessions?" (`--cache-store redis`): switch the app's cache
 * store and sessions to Redis once setup has made that safe (issue #60).
 *
 * Why not write `CACHE_STORE=redis` with the other `.env` values: the files step runs before
 * `@strutvane/redis` is installed. Its provider is what adds the `redis` cache store (framework 0.8
 * has only `memory`, `file` and `database` built in) and its installer is what lets
 * `config/session.ts` accept `SESSION_DRIVER=redis`. Until then an app with `CACHE_STORE=redis`
 * cannot boot (`unknown_cache_store`), and setup boots it several times (`node strut add`,
 * `auth:migration`, `migrate --seed`). So `.env` starts on `file` (`templates/env.ts`
 * `cacheStore`), and this module switches after the migrate step has installed the add-on:
 *
 * 1. ask Redis through the app itself: `node strut cache:forget <probe key> --store=redis`. It boots
 *    the app with the add-on's provider, connects with the `REDIS_*` settings and deletes one key
 *    that nobody uses, so it changes no data. In Docker mode it runs in the app container and
 *    reaches the `redis` service;
 * 2. when that worked, set `CACHE_STORE=redis` in `.env` and `.env.example`, and `SESSION_DRIVER=redis`
 *    when `config/session.ts` allows it (the add-on's installer edits the skeleton's line; a file it
 *    left alone keeps `file`, because a value the config refuses stops the boot);
 * 3. when Redis did not answer (no Redis server at `REDIS_HOST` on this computer), change nothing:
 *    a running app never starts depending on a server that is not there. The "Ready" box says so,
 *    with the two lines to set once Redis runs (`finish.ts`).
 *
 * Only the value the installer wrote (`file`) is replaced, so a store you chose yourself is kept,
 * and running the switch again (a retry, a resumed setup, a fresh clone) changes nothing more.
 * The queue stays on the database (`queueConnection`): the add-on's Redis queue is experimental.
 *
 * @module
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseEnv, setEnvValue } from '../env-file.ts'
import type { ProjectOptions } from '../options.ts'
import type { CommandResult } from '../spawn.ts'
import { type EnvFile, readEnvFile, writeEnvFile } from './env-io.ts'

/** The `.env` value the installer writes before the switch (the skeleton's own default). */
const BEFORE = 'file'

/** The longest reason kept for the step's message. */
const MAX_REASON = 160

/** The cache key the probe deletes: namespaced, so no app stores anything under it. */
export const REDIS_PROBE_KEY = 'strutvane:setup:redis-check'

/** What the switch did. */
export type RedisSwitch =
  /** `CACHE_STORE=redis` (and `SESSION_DRIVER=redis` when `sessions`) are in `.env` now. */
  | { readonly status: 'switched'; readonly sessions: boolean }
  /** Redis did not answer; `.env` is unchanged. `reason` is the app's last output line. */
  | { readonly status: 'not-reachable'; readonly reason: string }
  /** The cache answer is not Redis: nothing to do. */
  | { readonly status: 'not-asked' }

/**
 * Runs the probe, `node strut cache:forget <REDIS_PROBE_KEY> --store=redis`, in the app (the
 * migrate step's runner: the app container or this computer). The caller writes the argument list
 * out literally, so the printed-commands test checks that the command exists.
 */
export type RedisProbe = () => Promise<CommandResult>

/**
 * Whether `config/session.ts` lets `SESSION_DRIVER` be `redis`: true when the `oneOf` list of
 * allowed drivers names `'redis'` (the `@strutvane/redis` installer adds it to the skeleton's
 * `['file']`). A missing or differently shaped file is false: never a value the config refuses.
 *
 * @example
 * sessionsAllowRedis("driver: env.oneOf('SESSION_DRIVER', ['file', 'redis'], 'file'),") // true
 * sessionsAllowRedis("driver: env.oneOf('SESSION_DRIVER', ['file'], 'file'),") // false
 */
export function sessionsAllowRedis(source: string): boolean {
  const allowed = /env\.oneOf\(\s*['"]SESSION_DRIVER['"]\s*,\s*\[([^\]]*)\]/.exec(source)?.[1]
  return allowed !== undefined && /['"]redis['"]/.test(allowed)
}

/**
 * One env file's text with the Redis values: `CACHE_STORE` (and `SESSION_DRIVER` when `sessions`)
 * become `redis` only where they still hold the installer's `file`. A key that is missing or set
 * to anything else is left as it is.
 *
 * @example
 * withRedisStores('CACHE_STORE=file\nSESSION_DRIVER=file\n', true)
 * // 'CACHE_STORE=redis\nSESSION_DRIVER=redis\n'
 */
export function withRedisStores(text: string, sessions: boolean): string {
  const values = parseEnv(text)
  let next = text
  if (values.get('CACHE_STORE') === BEFORE) next = setEnvValue(next, 'CACHE_STORE', 'redis')
  if (sessions && values.get('SESSION_DRIVER') === BEFORE)
    next = setEnvValue(next, 'SESSION_DRIVER', 'redis')
  return next
}

/**
 * Switch the cache store and sessions to Redis when the Redis answer was picked and Redis answers
 * (see the module comment), editing the env files in `directory`. Call it only after `node strut add @strutvane/redis --yes` succeeded.
 *
 * @example
 * await switchToRedis(options, directory, () =>
 *   runStrut(context, ['cache:forget', REDIS_PROBE_KEY, '--store=redis']),
 * )
 * // { status: 'switched', sessions: true }
 */
export async function switchToRedis(
  options: Pick<ProjectOptions, 'cache'>,
  directory: string,
  runProbe: RedisProbe,
): Promise<RedisSwitch> {
  if (options.cache !== 'redis') return { status: 'not-asked' }
  const probe = await runProbe()
  if (probe.code !== 0) return { status: 'not-reachable', reason: lastLine(probe.output) }
  const sessionFile = join(directory, 'config', 'session.ts')
  const sessions = existsSync(sessionFile) && sessionsAllowRedis(readFileSync(sessionFile, 'utf8'))
  const files: EnvFile[] = ['.env', '.env.example']
  for (const file of files) {
    if (!existsSync(join(directory, file))) continue
    const text = readEnvFile(directory, file)
    const next = withRedisStores(text, sessions)
    if (next !== text) writeEnvFile(directory, file, next)
  }
  return { status: 'switched', sessions }
}

/** The last non-empty line of a command's output ('' when there is none). */
function lastLine(output: string): string {
  const lines = output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '')
  const last = lines.at(-1) ?? ''
  // A short reason for the step's one-line message; the whole output is in the setup log.
  return last.length > MAX_REASON ? `${last.slice(0, MAX_REASON - 1)}…` : last
}
