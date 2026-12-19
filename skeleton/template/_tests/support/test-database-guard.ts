// The safety checks around the test database, kept apart from test-database.ts (which talks to the
// database) so they are plain functions with nothing to connect to.
//
// Why a name check: test-database.ts rebuilds the test database from scratch (drops every table,
// then migrates) when an interrupted run left it half-migrated. Dropping tables is only acceptable
// on a database that is plainly for tests, so the helper refuses any DB_TEST_DATABASE whose name
// does not say so. The installer and .env.example name it `<app>_test` (MySQL, MariaDB,
// PostgreSQL) or `database/testing.sqlite` (SQLite), which pass.

/** What `.env` (with the real environment on top) holds, as the helper reads it. */
export type EnvValues = Readonly<Record<string, string | undefined>>

/**
 * The migration error codes (the framework's `MigrationError.code`) after which the test database
 * is rebuilt from scratch and migrated again, because the database, not the migrations, is what is
 * wrong:
 * - `migration_partial`: a migration stopped half-way last time (an interrupted run, on MySQL or
 *   MariaDB, where every schema change commits on its own);
 * - `migration_failed`: a statement failed, for example `Duplicate column name` when a run was cut
 *   off after the statement committed but before it was recorded;
 * - `migration_changed` / `migration_file_missing`: you edited or deleted a migration that already
 *   ran in the test database (normal while developing);
 * - `not_null_without_default`: rows left over from earlier test runs block a new NOT NULL column.
 *
 * Never `migration_locked` (another test file is migrating right now: rebuilding would drop its
 * tables) or a problem in the migration files themselves (`reserved_table`,
 * `migration_not_portable`), which a rebuild cannot fix.
 */
export const REBUILD_ON_CODES: ReadonlySet<string> = new Set([
  'migration_partial',
  'migration_failed',
  'migration_changed',
  'migration_file_missing',
  'not_null_without_default',
])

/** `test`, `tests` or `testing` as a whole word: `acme_test`, `testing.sqlite`, `test-acme`. */
const TEST_WORD = /(?:^|[^a-z0-9])(?:test|tests|testing)(?:[^a-z0-9]|$)/i

/** The last part of a path (`database/testing.sqlite` → `testing.sqlite`); a plain name as is. */
function baseName(name: string): string {
  return name.split(/[\\/]/).pop() ?? name
}

/**
 * Whether a database name (or SQLite file) says it is for tests: `test`, `tests` or `testing` as a
 * whole word of its last path part.
 *
 * @example
 * isTestDatabaseName('acme_test') // true
 * isTestDatabaseName('database/testing.sqlite') // true
 * isTestDatabaseName('acme') // false
 * isTestDatabaseName('latest') // false
 */
export function isTestDatabaseName(name: string): boolean {
  return TEST_WORD.test(baseName(name.trim()))
}

/** A name that would pass {@link isTestDatabaseName}, for the error message. */
function suggestedName(name: string): string {
  const base = baseName(name.trim())
  if (/\.(sqlite3?|db)$/i.test(base) || base !== name.trim()) return 'database/testing.sqlite'
  return `${base.replace(/[^A-Za-z0-9_]/g, '_')}_test`
}

/**
 * Throw unless `name` is plainly a test database (see {@link isTestDatabaseName}). `where` says
 * where the name came from, for the message.
 *
 * @example
 * assertTestDatabaseName('acme_test') // fine
 * assertTestDatabaseName('acme') // throws, suggesting acme_test
 */
export function assertTestDatabaseName(name: string, where = 'DB_TEST_DATABASE'): void {
  if (isTestDatabaseName(name)) return
  const suggestion = suggestedName(name)
  throw new Error(
    `${where} is "${name}", which does not look like a test database. npm test rebuilds the test database from scratch (it drops every table in it) when an interrupted run left it half-migrated, so it only runs on a database whose name says it is for tests ("test", "tests" or "testing" as a word). Set DB_TEST_DATABASE=${suggestion} in .env${suggestion.endsWith('.sqlite') ? '' : ` and create that database once (CREATE DATABASE ${suggestion})`}.`,
  )
}

/**
 * Check `.env` (with the real environment on top) before npm test touches a database, and return
 * the test database's name. Fails closed when the test database could be your local one:
 * DB_TEST_DATABASE empty, equal to DB_DATABASE, or not named as a test database, or a DB_URL /
 * DB_MIGRATION_URL that would point the connection somewhere else.
 *
 * @example
 * testDatabaseFrom({ DB_DATABASE: 'acme', DB_TEST_DATABASE: 'acme_test' }) // 'acme_test'
 */
export function testDatabaseFrom(env: EnvValues): string {
  const value = (key: string): string => (env[key] ?? '').trim()
  const test = value('DB_TEST_DATABASE')
  if (test === '')
    throw new Error(
      'DB_TEST_DATABASE is empty in .env. Set it (for example database/testing.sqlite) so npm test never touches your local database.',
    )
  if (test === value('DB_DATABASE'))
    throw new Error(
      'DB_TEST_DATABASE is the same as DB_DATABASE. Give the tests a database of their own, so npm test never touches your local data.',
    )
  for (const key of ['DB_URL', 'DB_MIGRATION_URL'])
    if (value(key) !== '')
      throw new Error(
        `${key} is set, and a URL names its own database, so the tests could reach your local one. Use the DB_HOST / DB_PORT / DB_USERNAME keys for development, or empty ${key} while testing.`,
      )
  assertTestDatabaseName(test)
  return test
}

/**
 * Whether a failed migration of the test database is fixed by rebuilding it (see
 * {@link REBUILD_ON_CODES}). Anything that is not a migration error (a lost connection, a wrong
 * password) is never a reason to drop tables.
 *
 * @example
 * shouldRebuild(new MigrationError('migration_partial', …)) // true
 * shouldRebuild(new Error('connect ECONNREFUSED')) // false
 */
export function shouldRebuild(error: unknown): boolean {
  if (!(error instanceof Error) || error.name !== 'MigrationError') return false
  const code: unknown = (error as Error & { readonly code?: unknown }).code
  return typeof code === 'string' && REBUILD_ON_CODES.has(code)
}

/**
 * The message when even a rebuilt test database cannot be migrated: the migrations themselves
 * fail, or the database refuses the drop. Says how to start again by hand.
 *
 * @example
 * rebuildFailedMessage('acme_test', 'mysql', 'Duplicate column name …')
 */
export function rebuildFailedMessage(test: string, engine: string, cause: string): string {
  const reset =
    engine === 'sqlite'
      ? `delete the file ${test} (npm test creates it again)`
      : `drop and recreate it (DROP DATABASE ${test}; CREATE DATABASE ${test};) and give your DB_USERNAME access to it again, as when you first created it`
  return `The test database ${test} was rebuilt from scratch and migrating it still failed: ${cause} If the migration itself is right, start the test database again by hand: ${reset}, then run npm test.`
}
