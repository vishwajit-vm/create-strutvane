/**
 * Framework 0.5.8 gives a database that can't be reached and a refused login their own codes
 * (`database_unreachable`, `database_login_failed`, exit 5), and `database_permission_denied`
 * carries `data.grants` and `data.grantsFor` (issue #28). Setup reads the code first, names the
 * `.env` keys the framework gave, and says whose login the GRANTs are for. Older output keeps
 * working (test/command-failure.test.ts, command-failure-mysql.test.ts).
 *
 * Fixtures: test/fixtures/framework-058-output.ts (CAPTURED: unreachable on four engines) and
 * framework-058-derived.ts (DERIVED from the framework's source: login and GRANT cases).
 */
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { type InstallerEnvironment, main } from '../src/main.ts'
import { loadState } from '../src/setup-state.ts'
import { commandFailure, usefulHint } from '../src/steps/command-failure.ts'
import { connectionProblem, frameworkDenial } from '../src/steps/own-server-check.ts'
import {
  MARIADB_NO_PASSWORD_LOGIN_MIGRATE_058,
  MYSQL_NO_RIGHTS_STATUS_JSON_058,
  MYSQL_WRONG_PASSWORD_STATUS_JSON_058,
  PGSQL_MIGRATION_ROLE_NO_CREATE_JSON_058,
  PGSQL_NO_ROLE_MIGRATE_058,
  PGSQL_WRONG_PASSWORD_STATUS_JSON_058,
} from './fixtures/framework-058-derived.ts'
import {
  MARIADB_UNREACHABLE_MIGRATE_058,
  MARIADB_UNREACHABLE_STATUS_JSON_058,
  MYSQL_HOST_NOT_FOUND_MIGRATE_058,
  MYSQL_UNREACHABLE_MIGRATE_058,
  MYSQL_UNREACHABLE_STATUS_JSON_058,
  PGSQL_UNREACHABLE_MIGRATE_058,
  PGSQL_UNREACHABLE_STATUS_JSON_058,
  SQLITE_UNOPENABLE_MIGRATE_058,
  SQLITE_UNOPENABLE_STATUS_JSON_058,
} from './fixtures/framework-058-output.ts'
import type { CapturedRun } from './fixtures/framework-output.ts'
import { fakeEnvironment, tempFolder } from './helpers/fakes.ts'
import { fakePrograms, type ProgramOverrides } from './helpers/programs.ts'

const DB_PASSWORD = 'Own-Pass-2828' // trufflehog:ignore (fake test password)

const of = (run: CapturedRun) => commandFailure(run.output, run.code)

const UNREACHABLE_JSON = [
  MYSQL_UNREACHABLE_STATUS_JSON_058,
  MARIADB_UNREACHABLE_STATUS_JSON_058,
  PGSQL_UNREACHABLE_STATUS_JSON_058,
]
const UNREACHABLE_HUMAN = [
  MYSQL_UNREACHABLE_MIGRATE_058,
  MARIADB_UNREACHABLE_MIGRATE_058,
  PGSQL_UNREACHABLE_MIGRATE_058,
]

describe('framework 0.5.8 codes, read before the driver words', () => {
  it('database_unreachable (--json, every engine): exit 5 → unreachable, with data.keys', () => {
    for (const run of UNREACHABLE_JSON) {
      expect(run.code).toBe(5)
      const failure = of(run)
      expect(failure).toMatchObject({
        cause: 'unreachable',
        code: 'database_unreachable',
        keys: 'DB_HOST / DB_PORT',
      })
      expect(failure.message).toMatch(
        /^Could not reach the (?:MySQL|MariaDB|PostgreSQL) server at 127\.0\.0\.1:43399: connect ECONNREFUSED/,
      )
      expect(usefulHint(failure)).toContain('point DB_HOST / DB_PORT in .env')
    }
  })

  it('the same in the human output (no code): the catalog shape with its hint → unreachable', () => {
    for (const run of [...UNREACHABLE_HUMAN, MYSQL_HOST_NOT_FOUND_MIGRATE_058]) {
      expect(run.code).toBe(5)
      expect(of(run).cause).toBe('unreachable')
      expect(of(run).keys).toBeUndefined() // only the envelope says the keys
    }
  })

  it('SQLite: a file that cannot be opened → unreachable, keys DB_DATABASE', () => {
    expect(of(SQLITE_UNOPENABLE_STATUS_JSON_058)).toMatchObject({
      cause: 'unreachable',
      keys: 'DB_DATABASE',
    })
    expect(of(SQLITE_UNOPENABLE_MIGRATE_058).cause).toBe('unreachable')
    expect(of(SQLITE_UNOPENABLE_MIGRATE_058).message).toContain(
      'Could not open the SQLite database',
    )
  })

  it('database_login_failed: 28P01, 28000, errno 1045 and 1698 → login refused', () => {
    expect(of(PGSQL_WRONG_PASSWORD_STATUS_JSON_058)).toMatchObject({
      cause: 'login-refused',
      code: 'database_login_failed',
      keys: 'DB_USERNAME / DB_PASSWORD',
    })
    expect(of(MYSQL_WRONG_PASSWORD_STATUS_JSON_058)).toMatchObject({
      cause: 'login-refused',
      keys: 'DB_MIGRATION_USERNAME / DB_MIGRATION_PASSWORD',
    })
    // 28000 and errno 1698 carry none of the words the older rules look for: only the shape.
    for (const run of [PGSQL_NO_ROLE_MIGRATE_058, MARIADB_NO_PASSWORD_LOGIN_MIGRATE_058])
      expect(of(run).cause).toBe('login-refused')
    expect(connectionProblem(PGSQL_WRONG_PASSWORD_STATUS_JSON_058.output).kind).toBe(
      'login-refused',
    )
    expect(connectionProblem(MYSQL_UNREACHABLE_STATUS_JSON_058.output).kind).toBe('other')
  })

  it('an unknown code, or a catalog-looking line without a hint, keeps the framework words', () => {
    const unknown = MYSQL_UNREACHABLE_STATUS_JSON_058.output.replaceAll(
      'database_unreachable',
      'database_something_new',
    )
    expect(commandFailure(unknown, 5)).toMatchObject({
      cause: 'other',
      code: 'database_something_new',
    })
    expect(commandFailure(unknown, 5).keys).toBeUndefined()
    expect(commandFailure('error Could not reach the moon server at x: y\n', 5).cause).toBe('other')
  })

  it('database_permission_denied: data.grants, and grantsFor says whose login', () => {
    const runtime = frameworkDenial(MYSQL_NO_RIGHTS_STATUS_JSON_058.output)
    expect(runtime).toMatchObject({ grantsFor: 'runtime' })
    expect(runtime?.statements).toEqual([
      "GRANT CREATE, ALTER, DROP, INDEX, REFERENCES, SELECT, INSERT, UPDATE, DELETE ON `acme`.* TO 'app_user'@'%';",
    ])
    const migration = frameworkDenial(PGSQL_MIGRATION_ROLE_NO_CREATE_JSON_058.output)
    expect(migration).toMatchObject({
      grantsFor: 'migration',
      statements: ['GRANT USAGE, CREATE ON SCHEMA "public" TO "app_owner";'],
    })
    // Without the framework's own grants, grantsFor is not repeated (it describes those grants).
    const noGrants = PGSQL_MIGRATION_ROLE_NO_CREATE_JSON_058.output.replace(
      /"grants": \[[^\]]*\],/,
      '"grants": [],',
    )
    expect(frameworkDenial(noGrants)?.grantsFor).toBeUndefined()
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

const migrateFails = (failure: CapturedRun): ProgramOverrides => ({
  strut: (spec) =>
    spec.args.includes('migrate') && !spec.args.includes('migrate:status')
      ? { code: failure.code, output: failure.output }
      : undefined,
})

const statusFails = (failure: CapturedRun): ProgramOverrides => ({
  strut: (spec) =>
    spec.args.includes('migrate:status')
      ? { code: failure.code, output: failure.output }
      : undefined,
})

const own = (db: 'mysql' | 'postgres', user: string) => [
  'acme',
  '--yes',
  '--no-docker',
  '--no-git',
  '--db',
  db,
  '--db-user',
  user,
]
const withPassword = { env: { STRUT_DB_PASSWORD: DB_PASSWORD } }

describe('setup says the 0.5.8 causes with the keys the framework named', () => {
  it('migrate, server down (--json) → "could not be reached" and the framework\'s keys', async () => {
    const status = MYSQL_UNREACHABLE_STATUS_JSON_058.output
      .replace('"command": "migrate:status"', '"command": "migrate"')
      .replace('migrate:status', 'migrate')
    const result = await run(
      own('mysql', 'root'),
      migrateFails({ ...MYSQL_UNREACHABLE_STATUS_JSON_058, output: status }),
      withPassword,
    )
    const output = result.output()
    expect(result.code).toBe(2)
    expect(output).toContain(
      'The database could not be reached, so migrations did not run: Could not reach the MySQL server at 127.0.0.1:43399',
    )
    expect(output).toContain(
      'Start the database server, or point DB_HOST / DB_PORT in .env at the one that runs, then run: npm run setup',
    )
    expect(output).not.toMatch(/report the bug|then run the command again/)
    expect(loadState(join(result.cwd, 'acme')).steps.migrate.status).toBe('failed')
  })

  it('migrate, a refused login (--json) → fix the keys the framework named', async () => {
    const result = await run(
      own('mysql', 'app_owner'),
      migrateFails(MYSQL_WRONG_PASSWORD_STATUS_JSON_058),
      withPassword,
    )
    const output = result.output()
    expect(output).toContain('The database refused the login, so migrations did not run')
    expect(output).toContain('Fix DB_MIGRATION_USERNAME / DB_MIGRATION_PASSWORD in .env')
  })

  it('migrate, a 28000 login in human output → login refused, the general keys', async () => {
    const result = await run(
      own('postgres', 'app_owner'),
      migrateFails(PGSQL_NO_ROLE_MIGRATE_058),
      withPassword,
    )
    expect(result.output()).toContain('The database refused the login')
    expect(result.output()).toContain('Fix DB_USERNAME / DB_PASSWORD in .env')
  })

  it("database step: a refused login names the framework's keys; unreachable names them too", async () => {
    const login = await run(
      own('postgres', 'app_user'),
      statusFails(PGSQL_WRONG_PASSWORD_STATUS_JSON_058),
      withPassword,
    )
    expect(login.output()).toContain(
      'PostgreSQL refused the login for user "app_user": wrong user name or password (DB_USERNAME / DB_PASSWORD in .env).',
    )
    const down = await run(
      own('postgres', 'postgres'),
      statusFails(PGSQL_UNREACHABLE_STATUS_JSON_058),
      withPassword,
    )
    expect(down.output()).toContain('node strut migrate:status could not reach PostgreSQL')
    expect(down.output()).toContain(
      'Start the database server (or change DB_HOST / DB_PORT in .env)',
    )
    for (const result of [login, down]) expect(result.code).toBe(2)
  })

  it('the GRANT says whose login it is for (grantsFor)', async () => {
    const runtime = await run(
      own('mysql', 'app_user'),
      migrateFails(MYSQL_NO_RIGHTS_STATUS_JSON_058),
      withPassword,
    )
    expect(runtime.output()).toContain(
      "an administrator runs this once for the app's own login (DB_USERNAME) (for example in phpMyAdmin, HeidiSQL or psql):",
    )
    expect(runtime.output()).toContain("ON `acme`.* TO 'app_user'@'%';")
    // The hint is always shown with the statements.
    expect(runtime.output()).toContain('Migrations need an account that owns the schema')
    const migration = await run(
      own('postgres', 'app_owner'),
      migrateFails(PGSQL_MIGRATION_ROLE_NO_CREATE_JSON_058),
      withPassword,
    )
    expect(migration.output()).toContain(
      "for the migrations' login (DB_MIGRATION_USERNAME) (for example in phpMyAdmin, HeidiSQL or psql):",
    )
    expect(migration.output()).toContain('GRANT USAGE, CREATE ON SCHEMA "public" TO "app_owner";')
  })
})
