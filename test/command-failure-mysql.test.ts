/**
 * MySQL and MariaDB failures are named by their cause, from the framework's REAL output
 * (test/fixtures/framework-output-mysql.ts, captured from framework 0.5.7 on MySQL 8.4 and
 * MariaDB 11.8, 2026-12-23): the server down, a wrong password, an account with no rights on the
 * database or no CREATE (`database_permission_denied`, exit 5), and a migration the server
 * refuses (`migration_failed`, then `migration_interrupted` on a second run). Issue #25.
 */
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { type InstallerEnvironment, main } from '../src/main.ts'
import { loadState } from '../src/setup-state.ts'
import { commandFailure, usefulHint } from '../src/steps/command-failure.ts'
import type { CapturedRun } from './fixtures/framework-output.ts'
import * as captured from './fixtures/framework-output-mysql.ts'
import { fakeEnvironment, tempFolder } from './helpers/fakes.ts'
import type { ProgramOverrides } from './helpers/programs.ts'
import { fakePrograms } from './helpers/programs.ts'

const DB_PASSWORD = 'Own-Pass-2525' // trufflehog:ignore (fake test password)

const of = (run: CapturedRun) => commandFailure(run.output, run.code)

/** One engine's captured runs, by cause. */
function engine(prefix: 'MYSQL' | 'MARIADB') {
  const runs: Record<string, CapturedRun> = { ...captured }
  const get = (name: string): CapturedRun => {
    const run = runs[`${prefix}_${name}`]
    if (run === undefined) throw new Error(`no fixture ${prefix}_${name}`)
    return run
  }
  return {
    label: prefix === 'MYSQL' ? 'MySQL' : 'MariaDB',
    connection: prefix === 'MYSQL' ? 'mysql' : 'mariadb',
    unreachable: [get('UNREACHABLE_STATUS_JSON'), get('UNREACHABLE_MIGRATE')],
    wrongPassword: [get('WRONG_PASSWORD_STATUS_JSON'), get('WRONG_PASSWORD_MIGRATE')],
    noRights: [get('NO_DATABASE_RIGHTS_STATUS_JSON'), get('NO_DATABASE_RIGHTS_MIGRATE')],
    noCreate: [get('NO_CREATE_MIGRATE'), get('NO_CREATE_MIGRATE_JSON')],
    refused: get('MIGRATION_FAILED_MIGRATE'),
    refusedJson: get('MIGRATION_FAILED_MIGRATE_JSON'),
    interrupted: get('MIGRATION_INTERRUPTED_MIGRATE_JSON'),
    hostNotFound: get('HOST_NOT_FOUND_MIGRATE'),
  }
}

describe.each([engine('MYSQL'), engine('MARIADB')])(
  '$label: the cause of each real failure',
  (db) => {
    it('server down: exit 1, the driver\'s ECONNREFUSED → unreachable, no "report the bug"', () => {
      for (const run of db.unreachable) {
        expect(run.code).toBe(1)
        expect(of(run)).toMatchObject({
          cause: 'unreachable',
          message: 'connect ECONNREFUSED 127.0.0.1:43399',
        })
        expect(usefulHint(of(run))).toBeUndefined()
      }
    })

    it('a host name that does not resolve (the stopped db service in Docker) → unreachable', () => {
      expect(of(db.hostNotFound)).toMatchObject({
        cause: 'unreachable',
        message: 'getaddrinfo ENOTFOUND db',
      })
    })

    it('wrong password: MySQL errno 1045 → login refused, never "unreachable"', () => {
      for (const run of db.wrongPassword) {
        expect(run.code).toBe(1)
        expect(of(run)).toMatchObject({
          cause: 'login-refused',
          message: "Access denied for user 'root'@'192.0.2.10' (using password: YES)",
        })
      }
    })

    it('no rights on the database (errno 1044): exit 5 → permission denied, with the GRANT', () => {
      for (const run of db.noRights) {
        expect(run.code).toBe(5)
        const failure = of(run)
        expect(failure).toMatchObject({
          cause: 'permission-denied',
          code: 'database_permission_denied',
        })
        expect(failure.message).toContain(`${db.label} refused the role "app_user"`)
        expect(failure.hint).toContain(
          "GRANT CREATE, ALTER, DROP, INDEX, REFERENCES, SELECT, INSERT, UPDATE, DELETE ON `acme`.* TO 'app_user'@'%';",
        )
      }
    })

    it('SELECT only (errno 1142, CREATE denied): exit 5 → permission denied, never "login"', () => {
      for (const run of db.noCreate) {
        expect(run.code).toBe(5)
        const failure = of(run)
        expect(failure).toMatchObject({ cause: 'permission-denied' })
        expect(failure.message).toContain("CREATE command denied to user 'app_reader'@'192.0.2.10'")
        expect(failure.hint).toContain("TO 'app_reader'@'192.0.2.10';")
      }
    })

    it('a migration the server refuses (errno 1050): failed run (--json), framework words (human)', () => {
      const json = of(db.refusedJson)
      expect(db.refusedJson.code).toBe(1)
      expect(json).toMatchObject({ cause: 'failed-run', code: 'migration_failed' })
      expect(json.message).toContain("Table 'ghosts' already exists")
      expect(json.hint).toContain('it resumes at the failed statement')
      // The human output carries no code: shown with the framework's own message and hint.
      const human = of(db.refused)
      expect(human.cause).toBe('other')
      expect(human.message).toContain("Table 'ghosts' already exists")
      expect(human.hint).toContain('it resumes at the failed statement')
    })

    it('the same migration run again (migration_interrupted) → failed run, with its hint', () => {
      const failure = of(db.interrupted)
      expect(failure).toMatchObject({ cause: 'failed-run', code: 'migration_interrupted' })
      expect(failure.message).toContain('may or may not have taken effect')
      expect(failure.message).toContain('CREATE TABLE `ghosts`')
      expect(failure.hint).toContain('SET `progress` = 1')
      expect(usefulHint(failure)).toBe(failure.hint)
    })
  },
)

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

/** `migrate --seed` fails with `failure`; migrate:status (database step) succeeds. */
const migrateFails = (failure: CapturedRun): ProgramOverrides => ({
  strut: (spec) =>
    spec.args.includes('migrate') && !spec.args.includes('migrate:status')
      ? { code: failure.code, output: failure.output }
      : undefined,
})

/** The database step's migrate:status fails with `failure`. */
const statusFails = (failure: CapturedRun): ProgramOverrides => ({
  strut: (spec) =>
    spec.args.includes('migrate:status')
      ? { code: failure.code, output: failure.output }
      : undefined,
})

const ownMysql = (user = 'root') => [
  'acme',
  '--yes',
  '--no-docker',
  '--no-git',
  '--db',
  'mysql',
  '--db-user',
  user,
]
const withPassword = { env: { STRUT_DB_PASSWORD: DB_PASSWORD } }
const mysql = engine('MYSQL')
const mariadb = engine('MARIADB')

describe('the migrate step on MySQL / MariaDB says each cause', () => {
  it.each([mysql, mariadb])('$label server down → "could not be reached"', async (db) => {
    const result = await run(
      ownMysql(),
      migrateFails(db.unreachable[1] as CapturedRun),
      withPassword,
    )
    expect(result.code).toBe(2)
    expect(result.output()).toContain(
      'The database could not be reached, so migrations did not run: connect ECONNREFUSED 127.0.0.1:43399',
    )
    expect(result.output()).not.toContain('report the bug')
    expect(loadState(join(result.cwd, 'acme')).steps.migrate.status).toBe('failed')
  })

  it.each([mysql, mariadb])('$label wrong password → the login keys to fix', async (db) => {
    const result = await run(
      ownMysql(),
      migrateFails(db.wrongPassword[1] as CapturedRun),
      withPassword,
    )
    expect(result.output()).toContain('The database refused the login')
    expect(result.output()).toContain('Fix DB_USERNAME / DB_PASSWORD in .env')
    expect(result.output()).not.toContain('could not be reached')
  })

  it.each([mysql, mariadb])("$label no rights → the framework's GRANT", async (db) => {
    for (const failure of [db.noRights[1], db.noCreate[0]] as CapturedRun[]) {
      const result = await run(ownMysql('app_user'), migrateFails(failure), withPassword)
      const output = result.output()
      expect(output).toMatch(
        /GRANT CREATE, ALTER, DROP, INDEX, REFERENCES, SELECT, INSERT, UPDATE, DELETE ON `acme`\.\* TO 'app_(?:user|reader)'@'(?:%|192\.0\.2\.10)';/,
      )
      expect(output).not.toMatch(/could not be reached|report the bug|refused the login/)
    }
  })

  it.each([mysql, mariadb])('$label a refused migration → its message and hint', async (db) => {
    const result = await run(ownMysql(), migrateFails(db.refused), withPassword)
    const output = result.output()
    expect(output).toContain('node strut migrate --seed failed (exit code 1)')
    expect(output).toContain("Table 'ghosts' already exists")
    expect(output).toContain('it resumes at the failed statement')
    expect(output).not.toContain('could not be reached')
  })

  it('a --json interrupted migration → "A migration failed", with the framework\'s hint', async () => {
    const result = await run(ownMysql(), migrateFails(mysql.interrupted), withPassword)
    const output = result.output()
    expect(output).toContain('A migration failed (exit code 1)')
    expect(output).toContain('SET `progress` = 1')
  })
})

describe('the database step on MySQL / MariaDB reads migrate:status --json', () => {
  it.each([mysql, mariadb])('$label: unreachable, login, no rights', async (db) => {
    const [downJson, ,] = db.unreachable
    const down = await run(ownMysql(), statusFails(downJson as CapturedRun), withPassword)
    expect(down.output()).toContain('node strut migrate:status could not reach MySQL')
    expect(down.output()).toContain('connect ECONNREFUSED 127.0.0.1:43399')

    const login = await run(
      ownMysql(),
      statusFails(db.wrongPassword[0] as CapturedRun),
      withPassword,
    )
    expect(login.output()).toContain('MySQL refused the login for user "root"')

    const denied = await run(
      ownMysql('app_user'),
      statusFails(db.noRights[0] as CapturedRun),
      withPassword,
    )
    expect(denied.output()).toContain("ON `acme`.* TO 'app_user'@'%';")
    expect(denied.output()).not.toContain('report the bug')
    for (const result of [down, login, denied]) {
      expect(result.code).toBe(2)
      expect(loadState(join(result.cwd, 'acme')).steps.database.status).toBe('failed')
    }
  })
})
