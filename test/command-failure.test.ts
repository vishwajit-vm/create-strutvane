/**
 * Setup names a failed `node strut` command by its cause, from the framework's REAL output
 * (test/fixtures/framework-output.ts, captured from framework 0.5.6 on PostgreSQL 17), never by
 * the exit code alone: exit 3 is the framework's validation code (a bad `.env`, a migration the
 * replay refuses), and an unreachable server or a wrong password exit 1 with the driver's words.
 * The `--json` problem code is read first; the human output by its shape.
 */
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { type InstallerEnvironment, main } from '../src/main.ts'
import { loadState } from '../src/setup-state.ts'
import { commandFailure, usefulHint } from '../src/steps/command-failure.ts'
import {
  type CapturedRun,
  ENV_INVALID_MIGRATE,
  ENV_INVALID_STATUS_JSON,
  MIGRATION_FAILED_MIGRATE,
  MIGRATION_FAILED_MIGRATE_JSON,
  NO_CONNECT_MIGRATE,
  NO_CONNECT_STATUS_JSON,
  NO_CREATE_MIGRATE,
  REPLAY_FAILED_MIGRATE,
  REPLAY_FAILED_STATUS_JSON,
  UNREACHABLE_MIGRATE,
  UNREACHABLE_STATUS_JSON,
  WRONG_PASSWORD_MIGRATE,
  WRONG_PASSWORD_STATUS_JSON,
} from './fixtures/framework-output.ts'
import { fakeEnvironment, tempFolder } from './helpers/fakes.ts'
import { fakePrograms, type ProgramOverrides } from './helpers/programs.ts'

const DB_PASSWORD = 'Own-Pass-5506' // trufflehog:ignore (fake test password)

const of = (run: CapturedRun) => commandFailure(run.output, run.code)

describe('the cause of each real failure', () => {
  it('(a) server down: exit 1, an unexpected driver error → unreachable', () => {
    for (const run of [UNREACHABLE_STATUS_JSON, UNREACHABLE_MIGRATE]) {
      expect(run.code).toBe(1)
      expect(of(run)).toMatchObject({
        cause: 'unreachable',
        message: 'connect ECONNREFUSED 127.0.0.1:48156',
      })
      expect(usefulHint(of(run))).toBeUndefined() // "report the bug" is not advice for this
    }
    expect(of(UNREACHABLE_STATUS_JSON).code).toBe('internal_error')
  })

  it('(b) wrong password: exit 1 → login refused, never "unreachable"', () => {
    for (const run of [WRONG_PASSWORD_STATUS_JSON, WRONG_PASSWORD_MIGRATE]) {
      expect(run.code).toBe(1)
      expect(of(run)).toMatchObject({
        cause: 'login-refused',
        message: 'password authentication failed for user "postgres"',
      })
    }
  })

  it("(c) the app's own files or settings: exit 3 → project, with the framework's hint", () => {
    const replay = of(REPLAY_FAILED_STATUS_JSON)
    expect(REPLAY_FAILED_STATUS_JSON.code).toBe(3)
    expect(replay).toMatchObject({ cause: 'project', code: 'replay_failed' })
    expect(replay.message).toContain('The table "cache" already exists')
    expect(replay.hint).toContain("use schema.table('cache', …)")
    expect(of(REPLAY_FAILED_MIGRATE)).toMatchObject({ cause: 'project' })
    expect(of(REPLAY_FAILED_MIGRATE).hint).toContain('delete it')
    const env = of(ENV_INVALID_STATUS_JSON)
    expect(env).toMatchObject({ cause: 'project', code: 'env_invalid' })
    expect(env.message).toContain('DB_CONNECTION: must be mysql, mariadb, pgsql')
    expect(env.hint).toContain('node strut env:check')
    const human = of(ENV_INVALID_MIGRATE)
    expect(human.cause).toBe('project')
    expect(human.message).toContain('DB_CONNECTION: must be')
    expect(human.hint).toContain('set these keys in your .env file')
  })

  it('a migration the database refuses: exit 1 → failed run, with its own hint', () => {
    for (const run of [MIGRATION_FAILED_MIGRATE_JSON, MIGRATION_FAILED_MIGRATE]) {
      expect(run.code).toBe(1)
      const failure = of(run)
      expect(failure.message).toContain('relation "ghosts" already exists')
      expect(failure.hint).toContain('Nothing from this migration was applied')
    }
    expect(of(MIGRATION_FAILED_MIGRATE_JSON)).toMatchObject({
      cause: 'failed-run',
      code: 'migration_failed',
    })
    // The human output carries no code: it is shown with the framework's words.
    expect(of(MIGRATION_FAILED_MIGRATE).cause).toBe('other')
  })

  it('(d) a login without rights: exit 5 database_permission_denied → permission denied', () => {
    for (const run of [NO_CONNECT_STATUS_JSON, NO_CONNECT_MIGRATE, NO_CREATE_MIGRATE]) {
      expect(run.code).toBe(5)
      expect(of(run)).toMatchObject({
        cause: 'permission-denied',
        code: 'database_permission_denied',
      })
    }
  })

  it('a timeout quoted inside an explained failure is not "unreachable"', () => {
    const output = `error 2026_01_01_x: 2026_01_01_x failed at statement 1 of 1: canceling statement due to lock timeout (ETIMEDOUT)
  → Nothing from this migration was applied (it ran in one transaction). Fix the migration or the data, then run node strut migrate again.
`
    expect(commandFailure(output, 1).cause).toBe('other')
    // MySQL 1044 names a database: about rights, never the password.
    expect(
      commandFailure(
        "error Unexpected error: Access denied for user 'lim'@'%' to database 'shop'\n",
        1,
      ).cause,
    ).toBe('other')
  })

  it('output with no report at all: the last line, cause from the driver words only', () => {
    expect(commandFailure('npm ERR! something broke\n', 1)).toEqual({
      cause: 'other',
      message: 'npm ERR! something broke',
    })
    expect(commandFailure('', 3)).toEqual({ cause: 'other', message: '' })
  })
})

async function run(
  argv: string[],
  overrides: ProgramOverrides,
  extra: Partial<InstallerEnvironment> = {},
) {
  const cwd = tempFolder()
  const world = fakePrograms(overrides)
  const session = fakeEnvironment({ ...extra, cwd, argv, spawn: world.spawn })
  const code = await main(session.environment)
  return { code, cwd, output: session.output }
}

/** A migrate step that fails with `failure`; migrate:status (database step) succeeds. */
const migrateFails = (failure: CapturedRun): ProgramOverrides => ({
  strut: (spec) =>
    spec.args.includes('migrate') && !spec.args.includes('migrate:status')
      ? { code: failure.code, output: failure.output }
      : undefined,
})

/** A database step whose migrate:status fails with `failure`. */
const statusFails = (failure: CapturedRun): ProgramOverrides => ({
  strut: (spec) =>
    spec.args.includes('migrate:status')
      ? { code: failure.code, output: failure.output }
      : undefined,
})

const ownPostgres = [
  'acme',
  '--yes',
  '--no-docker',
  '--no-git',
  '--db',
  'postgres',
  '--db-user',
  'postgres',
]
const withPassword = { env: { STRUT_DB_PASSWORD: DB_PASSWORD } }

describe('the migrate step says each cause, never "could not be reached" for exit 3', () => {
  it('(a) server down → "could not be reached" with the driver\'s words', async () => {
    const result = await run(ownPostgres, migrateFails(UNREACHABLE_MIGRATE), withPassword)
    expect(result.code).toBe(2)
    expect(result.output()).toContain(
      'The database could not be reached, so migrations did not run: connect ECONNREFUSED 127.0.0.1:48156',
    )
    expect(result.output()).toContain('Start the database server and check DB_HOST / DB_PORT')
    expect(loadState(join(result.cwd, 'acme')).steps.migrate.status).toBe('failed')
  })

  it('(b) wrong password → the login, the keys to fix', async () => {
    const result = await run(ownPostgres, migrateFails(WRONG_PASSWORD_MIGRATE), withPassword)
    expect(result.code).toBe(2)
    expect(result.output()).toContain('The database refused the login')
    expect(result.output()).toContain('Fix DB_USERNAME / DB_PASSWORD in .env')
    expect(result.output()).not.toContain('could not be reached')
  })

  it("(c) a migration the replay refuses (exit 3) → the app's files, the framework's hint", async () => {
    const result = await run(ownPostgres, migrateFails(REPLAY_FAILED_MIGRATE), withPassword)
    expect(result.code).toBe(2)
    const output = result.output()
    expect(output).toContain(
      "node strut migrate --seed stopped on the app's own files or settings (exit code 3)",
    )
    expect(output).toContain('The table "cache" already exists')
    expect(output).toContain("use schema.table('cache', …) in a new migration")
    expect(output).toContain('then run: npm run setup')
    expect(output).not.toContain('could not be reached')
  })

  it("(c) an invalid .env (exit 3) → the key and the framework's fix", async () => {
    const result = await run(ownPostgres, migrateFails(ENV_INVALID_MIGRATE), withPassword)
    const output = result.output()
    expect(output).toContain('DB_CONNECTION: must be mysql, mariadb, pgsql')
    expect(output).toContain('set these keys in your .env file')
    expect(output).not.toContain('could not be reached')
  })

  it("a migration the database refuses → its message and the framework's hint", async () => {
    const result = await run(ownPostgres, migrateFails(MIGRATION_FAILED_MIGRATE), withPassword)
    const output = result.output()
    expect(output).toContain('node strut migrate --seed failed (exit code 1)')
    expect(output).toContain('relation "ghosts" already exists')
    expect(output).toContain('Nothing from this migration was applied')
    expect(output).not.toContain('could not be reached')
  })

  it("(d) exit 5 → the framework's GRANT hint (B-14)", async () => {
    const result = await run(
      [...ownPostgres.slice(0, -1), 'c2app_user'],
      migrateFails(NO_CONNECT_MIGRATE),
      withPassword,
    )
    const output = result.output()
    expect(output).toContain('GRANT CONNECT ON DATABASE "acme" TO "c2app_user";')
    expect(output).toContain('Do that, then run: npm run setup')
    expect(output).not.toMatch(/could not be reached|report the bug/)
  })
})

describe('the database step reads the --json problem code', () => {
  it('(a) unreachable, (b) login, (c) project, (d) permission', async () => {
    const down = await run(ownPostgres, statusFails(UNREACHABLE_STATUS_JSON), withPassword)
    expect(down.output()).toContain('node strut migrate:status could not reach PostgreSQL')
    expect(down.output()).toContain('connect ECONNREFUSED 127.0.0.1:48156')
    expect(down.output()).not.toContain('report the bug')

    const login = await run(ownPostgres, statusFails(WRONG_PASSWORD_STATUS_JSON), withPassword)
    expect(login.output()).toContain('PostgreSQL refused the login for user "postgres"')

    const project = await run(ownPostgres, statusFails(REPLAY_FAILED_STATUS_JSON), withPassword)
    expect(project.output()).toContain(
      "node strut migrate:status stopped on the app's own files or settings (exit code 3)",
    )
    expect(project.output()).toContain("use schema.table('cache', …)")

    const env = await run(ownPostgres, statusFails(ENV_INVALID_STATUS_JSON), withPassword)
    expect(env.output()).toContain('DB_CONNECTION: must be mysql')
    expect(env.output()).toContain('node strut env:check')

    const denied = await run(ownPostgres, statusFails(NO_CONNECT_STATUS_JSON), withPassword)
    expect(denied.output()).toContain('GRANT CONNECT ON DATABASE "acme" TO "c2app_user";')
    for (const result of [down, login, project, env, denied]) {
      expect(result.code).toBe(2)
      expect(loadState(join(result.cwd, 'acme')).steps.database.status).toBe('failed')
    }
  })
})

describe('the human report is the framework\'s own, not any line starting "error "', () => {
  it('an app line starting "error " before the framework report does not win', () => {
    const output = `seeding users\nerror while warming cache, skipped\n${ENV_INVALID_MIGRATE.output}`
    expect(commandFailure(output, ENV_INVALID_MIGRATE.code)).toEqual(of(ENV_INVALID_MIGRATE))
    const after = `${MIGRATION_FAILED_MIGRATE.output}`
    expect(commandFailure(`error from a seeder log\n${after}`, 1)).toEqual(
      of(MIGRATION_FAILED_MIGRATE),
    )
  })

  it('with no hinted report, the last "error" line is used', () => {
    expect(commandFailure('error first\nerror second\n', 1)).toMatchObject({ message: 'second' })
  })
})
