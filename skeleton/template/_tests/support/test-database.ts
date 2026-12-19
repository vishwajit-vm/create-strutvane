// The test database, brought up to date before a feature test boots the app (what Laravel's
// RefreshDatabase does first). `npm test` runs with APP_ENV=testing, where the app uses
// DB_TEST_DATABASE instead of DB_DATABASE, so your local data is never touched; that database
// starts empty, and without this the app's providers (sign-in, for one) find no tables.
//
// Normally it only applies pending migrations, so test files that start together (each calls this
// in beforeAll) leave each other's tables alone. When the test database is not in a state that
// migrations can continue from, it is rebuilt from scratch instead: every table dropped, then every
// migration run (node strut migrate:fresh, on the test database only). That happens when:
// - a run was cut off while migrating (a hook timeout, Ctrl+C). On MySQL and MariaDB every schema
//   change commits on its own, so the database is left half-migrated, and without the rebuild
//   every later npm test failed (for example "Duplicate column name 'current_team_id'");
// - a migration that already ran in the test database was edited or deleted;
// - rows left by earlier runs block a new NOT NULL column.
//
// It refuses to run when the test database could be your local one: DB_TEST_DATABASE empty, equal
// to DB_DATABASE, or not named as a test database (`acme_test`, `database/testing.sqlite`), or a
// DB_URL / DB_MIGRATION_URL that would point it somewhere else; and before migrating it asks the
// server which database the connection really reached. The checks are in test-database-guard.ts.
// On MySQL, MariaDB and PostgreSQL the test database must exist (create it once: CREATE DATABASE
// <name>); SQLite creates the file.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseEnv } from 'node:util'
import {
  type Connection,
  databaseSettings,
  freshMigrations,
  MigrationError,
  migrationSettings,
  openDatabase,
  replayInSandbox,
  runMigrations,
  schemaMigrationStatus,
  sql,
} from '@strutvane/framework/database'
import {
  assertTestDatabaseName,
  rebuildFailedMessage,
  shouldRebuild,
  testDatabaseFrom,
} from './test-database-guard.ts'

const ROOT = join(import.meta.dirname, '..', '..')

/**
 * How long a test file waits for another one that is migrating the same test database (the
 * migration lock), in ms. Below the feature test's 120 s `beforeAll` timeout, so a wait that runs
 * out fails with the framework's "another migrator" message rather than a bare hook timeout.
 */
const LOCK_TIMEOUT_MS = 110_000

/** `.env` with the real environment on top (the same order the app reads them in). */
function readEnv(): Record<string, string | undefined> {
  const file = join(ROOT, '.env')
  const fromFile = existsSync(file) ? parseEnv(readFileSync(file, 'utf8')) : {}
  return { ...fromFile, ...process.env }
}

/**
 * The database a MySQL, MariaDB or PostgreSQL connection really reached, asked of the server
 * (`undefined` for SQLite, whose file comes straight from DB_TEST_DATABASE).
 */
async function connectedDatabase(connection: Connection): Promise<string | undefined> {
  const dialect = connection.grammar.dialect
  if (dialect === 'sqlite') return undefined
  const current = dialect === 'postgres' ? sql`current_database()` : sql`DATABASE()`
  const row = (await connection.run(sql`SELECT ${current} AS ${sql.id('name')}`)).rows[0]
  return String(row?.['name'] ?? '')
}

/** One line on stderr, so a rebuild is never silent (vitest shows it with the test file). */
function note(message: string): void {
  process.stderr.write(`${message}\n`)
}

/**
 * Apply every pending migration in database/migrations to the test database (DB_TEST_DATABASE),
 * rebuilding it from scratch when an interrupted or outdated run left it unusable. Call it in
 * `beforeAll`, before `app.boot()`.
 *
 * @example
 * beforeAll(async () => {
 *   await migrateTestDatabase()
 *   await app.boot()
 * }, 120_000)
 */
export async function migrateTestDatabase(): Promise<void> {
  const env = readEnv()
  const test = testDatabaseFrom(env)
  const settings = migrationSettings(databaseSettings({ ...env, DB_DATABASE: test }, ROOT))
  const connection = await openDatabase(settings, { forMigrations: { lockTimeoutMs: 10_000 } })
  try {
    // Fail closed before anything can be dropped: the server must be on the test database.
    const reached = await connectedDatabase(connection)
    if (reached !== undefined) {
      // Case aside: MySQL on Windows and macOS stores database names in lower case.
      if (reached.toLowerCase() !== test.toLowerCase())
        throw new Error(
          `npm test meant to migrate the test database ${test}, but the connection reached "${reached}". Nothing was changed. Check the DB_* keys in .env (and the environment) for a setting that picks another database.`,
        )
      assertTestDatabaseName(reached, 'The connected database')
    }
    const replay = await replayInSandbox(join(ROOT, 'database', 'migrations'))
    const { drift } = await schemaMigrationStatus(connection, replay)
    let reason = drift.find((entry) => entry.kind === 'partial')
      ? `a migration in the test database ${test} stopped half-way (an interrupted npm test)`
      : drift.length > 0
        ? `the test database ${test} ran a migration that has since changed or gone`
        : undefined
    if (reason === undefined)
      try {
        await runMigrations(connection, replay, { lockTimeoutMs: LOCK_TIMEOUT_MS })
        return
      } catch (error) {
        if (!shouldRebuild(error)) throw error
        reason = `migrating the test database ${test} failed (${error instanceof MigrationError ? error.code : 'error'})`
      }
    note(`${reason}: rebuilding it from scratch (every table dropped, then migrated; tests only).`)
    try {
      await freshMigrations(connection, replay, { lockTimeoutMs: LOCK_TIMEOUT_MS })
    } catch (error) {
      if (!(error instanceof MigrationError)) throw error
      throw new Error(rebuildFailedMessage(test, settings.connection, error.message), {
        cause: error,
      })
    }
  } finally {
    await connection.close()
  }
}
