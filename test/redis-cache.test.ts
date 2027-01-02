/**
 * Issue #60 (hospital test app, create-strutvane 0.5.8): `--cache-store redis` wrote
 * `CACHE_STORE=file` and `SESSION_DRIVER=file`, and left the switch to the developer although the
 * redis add-on and its container were installed and healthy. Now the migrate step switches both to
 * `redis` once the add-on is installed and Redis answers a probe through the app; without an
 * answer nothing changes and the "Ready" box says what to start and set. The default answer
 * (`database`) still writes `CACHE_STORE=database`.
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { parseEnv } from '../src/env-file.ts'
import { readyLines } from '../src/finish.ts'
import { type Answers, resolveOptions } from '../src/options.ts'
import type { CommandResult, CommandSpec } from '../src/spawn.ts'
import { migrateStep } from '../src/steps/migrate.ts'
import {
  REDIS_PROBE_KEY,
  sessionsAllowRedis,
  switchToRedis,
  withRedisStores,
} from '../src/steps/redis-cache.ts'
import type { StepContext } from '../src/steps/types.ts'
import { renderProject } from '../src/templates/project.ts'
import { tempFolder } from './helpers/fakes.ts'

const FOLDERS: string[] = []
afterAll(() => {
  for (const path of FOLDERS) rmSync(path, { recursive: true, force: true })
})

const SKELETON_SESSION = "  driver: env.oneOf('SESSION_DRIVER', ['file'], 'file'),\n"
const REDIS_SESSION = "  driver: env.oneOf('SESSION_DRIVER', ['file', 'redis'], 'file'),\n"

/** Resolved options for a project created inside `parent`. */
function optionsIn(parent: string, answers: Answers) {
  return resolveOptions(
    {
      name: 'acme',
      auth: 'email',
      database: 'sqlite',
      docker: false,
      adminEmail: 'a@acme.test',
      agents: false,
      ...answers,
    },
    parent,
  )
}

/**
 * A rendered project on disk (`.env`, `.env.example`, `config/session.ts`), with the session
 * config as the redis installer leaves it unless `session` says otherwise (`null`: no file).
 */
function project(answers: Answers, session: string | null = REDIS_SESSION) {
  const parent = tempFolder('redis-cache-')
  FOLDERS.push(parent)
  const options = optionsIn(parent, answers)
  // The project folder is <parent>/<name>, as the installer creates it.
  const directory = options.directory
  mkdirSync(directory, { recursive: true })
  const files = renderProject(options)
  for (const name of ['.env', '.env.example'])
    writeFileSync(join(directory, name), files.find((f) => f.path === name)?.content ?? '')
  if (session !== null) {
    mkdirSync(join(directory, 'config'), { recursive: true })
    writeFileSync(join(directory, 'config', 'session.ts'), session)
  }
  return { directory, options }
}

const env = (directory: string, name = '.env') =>
  parseEnv(readFileSync(join(directory, name), 'utf8'))

const ok = async (): Promise<CommandResult> => ({ code: 0, output: '', notFound: false })

describe('the env files setup writes before the add-on exists', () => {
  it('the default answer writes CACHE_STORE=database, the Redis answer starts on file', () => {
    const database = project({})
    expect(database.options.cache).toBe('database')
    expect(env(database.directory).get('CACHE_STORE')).toBe('database')
    const redis = project({ cache: 'redis', previewCatalogue: true })
    // file until the migrate step: the redis store needs the add-on's provider to exist.
    expect(env(redis.directory).get('CACHE_STORE')).toBe('file')
    expect(env(redis.directory).get('SESSION_DRIVER')).toBe('file')
  })
})

describe('sessionsAllowRedis', () => {
  it('is true only when the SESSION_DRIVER list names redis', () => {
    expect(sessionsAllowRedis(REDIS_SESSION)).toBe(true)
    expect(sessionsAllowRedis('env.oneOf("SESSION_DRIVER", ["redis"], "redis")')).toBe(true)
    expect(sessionsAllowRedis(SKELETON_SESSION)).toBe(false)
    expect(sessionsAllowRedis("driver: env.string('SESSION_DRIVER', 'redis'),")).toBe(false)
    expect(sessionsAllowRedis("env.oneOf('CACHE_DRIVER', ['redis'], 'redis')")).toBe(false)
    expect(sessionsAllowRedis('')).toBe(false)
  })
})

describe('withRedisStores', () => {
  it("replaces only the installer's file values", () => {
    expect(withRedisStores('CACHE_STORE=file\nSESSION_DRIVER=file\n', true)).toBe(
      'CACHE_STORE=redis\nSESSION_DRIVER=redis\n',
    )
    expect(withRedisStores('CACHE_STORE=file\nSESSION_DRIVER=file\n', false)).toBe(
      'CACHE_STORE=redis\nSESSION_DRIVER=file\n',
    )
  })

  it('keeps a store you chose, and adds no missing key', () => {
    const chosen = 'CACHE_STORE=database\nSESSION_DRIVER=file\n'
    expect(withRedisStores(chosen, false)).toBe(chosen)
    expect(withRedisStores('APP_NAME=acme\n', true)).toBe('APP_NAME=acme\n')
  })

  it('is idempotent', () => {
    const once = withRedisStores('CACHE_STORE=file\nSESSION_DRIVER=file\n', true)
    expect(withRedisStores(once, true)).toBe(once)
  })
})

describe('switchToRedis', () => {
  it('does nothing, and asks nothing, for the database answer', async () => {
    const { directory, options } = project({})
    let asked = false
    const result = await switchToRedis(options, directory, async () => {
      asked = true
      return ok()
    })
    expect(result).toEqual({ status: 'not-asked' })
    expect(asked).toBe(false)
    expect(env(directory).get('CACHE_STORE')).toBe('database')
  })

  it('switches the cache and sessions in .env and .env.example when Redis answers', async () => {
    const { directory, options } = project({ cache: 'redis', previewCatalogue: true })
    expect(await switchToRedis(options, directory, ok)).toEqual({
      status: 'switched',
      sessions: true,
    })
    for (const name of ['.env', '.env.example']) {
      expect(env(directory, name).get('CACHE_STORE'), name).toBe('redis')
      expect(env(directory, name).get('SESSION_DRIVER'), name).toBe('redis')
    }
    // The queue stays on the database (the add-on's Redis queue is experimental).
    expect(env(directory).get('QUEUE_CONNECTION')).toBe('database')
  })

  it('keeps sessions on file when config/session.ts does not allow redis', async () => {
    for (const session of [SKELETON_SESSION, null]) {
      const { directory, options } = project({ cache: 'redis', previewCatalogue: true }, session)
      expect(await switchToRedis(options, directory, ok)).toEqual({
        status: 'switched',
        sessions: false,
      })
      expect(env(directory).get('CACHE_STORE')).toBe('redis')
      expect(env(directory).get('SESSION_DRIVER')).toBe('file')
    }
  })

  it('changes nothing when Redis does not answer, and says why in one short line', async () => {
    const { directory, options } = project({ cache: 'redis', previewCatalogue: true })
    const before = readFileSync(join(directory, '.env'), 'utf8')
    const long = `error connect ECONNREFUSED 127.0.0.1:6379 ${'x'.repeat(300)}`
    const result = await switchToRedis(options, directory, async () => ({
      code: 1,
      output: `booting\n\n${long}\n\n`,
      notFound: false,
    }))
    expect(result.status).toBe('not-reachable')
    const reason = result.status === 'not-reachable' ? result.reason : ''
    expect(reason.startsWith('error connect ECONNREFUSED')).toBe(true)
    expect(reason.length).toBeLessThanOrEqual(160)
    expect(readFileSync(join(directory, '.env'), 'utf8')).toBe(before)
    const silent = await switchToRedis(options, directory, async () => ({
      code: 1,
      output: '',
      notFound: false,
    }))
    expect(silent).toEqual({ status: 'not-reachable', reason: '' })
  })

  it('skips an env file that is not there', async () => {
    const { directory, options } = project({ cache: 'redis', previewCatalogue: true })
    rmSync(join(directory, '.env.example'))
    expect((await switchToRedis(options, directory, ok)).status).toBe('switched')
    expect(env(directory).get('CACHE_STORE')).toBe('redis')
  })
})

/** The migrate step in a rendered project, with a spawner that answers the probe with `probe`. */
function migrateIn(answers: Answers, probe: CommandResult) {
  const { directory, options } = project(answers)
  const calls: string[][] = []
  const spawn = async (spec: CommandSpec): Promise<CommandResult> => {
    const args = spec.args.slice(1)
    calls.push(args)
    return args[0] === 'cache:forget' ? probe : { code: 0, output: '', notFound: false }
  }
  const partial: Partial<StepContext> = {
    directory,
    options,
    spawn,
    execPath: process.execPath,
    logFile: join(directory, 'setup.log'),
    generatePassword: () => 'Abcd-Efgh-Jkmn-Pqrs', // trufflehog:ignore
    typedAdminPassword: undefined,
  }
  return { context: partial as StepContext, calls, directory, options }
}

describe('the migrate step switches to Redis last (issue #60)', () => {
  it('probes after the add-on and migrate ran, then switches and says so', async () => {
    const { context, calls, directory } = migrateIn(
      { cache: 'redis', features: ['redis'], previewCatalogue: true },
      { code: 0, output: '', notFound: false },
    )
    const outcome = await migrateStep.run(context)
    expect(outcome.status).toBe('done')
    const commands = calls.map((args) => args[0])
    expect(commands.indexOf('add')).toBeLessThan(commands.indexOf('migrate'))
    expect(calls.at(-1)).toEqual(['cache:forget', REDIS_PROBE_KEY, '--store=redis'])
    expect(outcome.status === 'done' ? outcome.message : '').toMatch(
      /; cache and sessions on Redis$/,
    )
    expect(env(directory).get('CACHE_STORE')).toBe('redis')
    expect(env(directory).get('SESSION_DRIVER')).toBe('redis')
  })

  it('says "cache on Redis" when sessions had to stay on file', async () => {
    const { context, directory } = migrateIn(
      { cache: 'redis', features: ['redis'], previewCatalogue: true },
      { code: 0, output: '', notFound: false },
    )
    writeFileSync(join(directory, 'config', 'session.ts'), SKELETON_SESSION)
    const outcome = await migrateStep.run(context)
    expect(outcome.status === 'done' ? outcome.message : '').toMatch(/; cache on Redis$/)
  })

  it('finishes on file when Redis does not answer: setup is not failed for it', async () => {
    const { context, directory } = migrateIn(
      { cache: 'redis', features: ['redis'], previewCatalogue: true },
      { code: 1, output: 'Redis did not answer at 127.0.0.1:6379', notFound: false },
    )
    const outcome = await migrateStep.run(context)
    expect(outcome.status).toBe('done')
    expect(outcome.status === 'done' ? outcome.message : '').toContain(
      '; cache stays file: Redis did not answer (Redis did not answer at 127.0.0.1:6379)',
    )
    expect(env(directory).get('CACHE_STORE')).toBe('file')
    const silent = migrateIn(
      { cache: 'redis', features: ['redis'], previewCatalogue: true },
      { code: 1, output: '', notFound: false },
    )
    const quiet = await migrateStep.run(silent.context)
    expect(quiet.status === 'done' ? quiet.message : '').toMatch(
      /; cache stays file: Redis did not answer$/,
    )
  })

  it('never probes Redis for the database answer', async () => {
    const { context, calls } = migrateIn({}, { code: 0, output: '', notFound: false })
    await migrateStep.run(context)
    expect(calls.some((args) => args[0] === 'cache:forget')).toBe(false)
  })
})

describe('the Ready box names the store the app runs on', () => {
  it('says redis after the switch', async () => {
    const { directory, options } = project({
      cache: 'redis',
      features: ['redis'],
      previewCatalogue: true,
    })
    await switchToRedis(options, directory, ok)
    const line = readyLines(options, []).find((l) => l.startsWith('Cache'))
    expect(line).toBe('Cache        redis (CACHE_STORE=redis, SESSION_DRIVER=redis in .env)')
  })

  it('says redis without sessions when they stayed on file', async () => {
    const { directory, options } = project(
      { cache: 'redis', features: ['redis'], previewCatalogue: true },
      SKELETON_SESSION,
    )
    await switchToRedis(options, directory, ok)
    const line = readyLines(options, []).find((l) => l.startsWith('Cache'))
    expect(line).toBe('Cache        redis (CACHE_STORE=redis in .env)')
  })

  it('without an answer: what to start (Docker: the container) and the two keys to set', () => {
    const local = project({ cache: 'redis', features: ['redis'], previewCatalogue: true })
    const localLine = readyLines(local.options, []).find((l) => l.startsWith('Cache')) ?? ''
    expect(localLine).toContain('start a Redis server at REDIS_HOST')
    expect(localLine).toContain('CACHE_STORE=redis and SESSION_DRIVER=redis')
    const docker = project({
      cache: 'redis',
      features: ['redis'],
      previewCatalogue: true,
      docker: true,
      database: 'postgres',
    })
    const dockerLine = readyLines(docker.options, []).find((l) => l.startsWith('Cache')) ?? ''
    expect(dockerLine).toContain('start the redis container (node strut services:up)')
  })
})
