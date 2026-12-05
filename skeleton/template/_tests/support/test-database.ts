// The test database, brought up to date before a feature test boots the app (what Laravel's
// RefreshDatabase does first). `npm test` runs with APP_ENV=testing, where the app uses
// DB_TEST_DATABASE instead of DB_DATABASE, so your local data is never touched; that database
// starts empty, and without this the app's providers (sign-in, for one) find no tables.
//
// It only migrates (pending migrations, never a drop), and it refuses to run when the test
// database could be your local one: DB_TEST_DATABASE empty or equal to DB_DATABASE, or a DB_URL /
// DB_MIGRATION_URL that would point it somewhere else. On MySQL, MariaDB and PostgreSQL the test
// database must exist (create it once: CREATE DATABASE <name>); SQLite creates the file.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseEnv } from 'node:util'
import {
  databaseSettings,
  migrationSettings,
  openDatabase,
  replayInSandbox,
  runMigrations,
} from '@strutvane/framework/database'

const ROOT = join(import.meta.dirname, '..', '..')

/** `.env` with the real environment on top (the same order the app reads them in). */
function readEnv(): Record<string, string | undefined> {
  const file = join(ROOT, '.env')
  const fromFile = existsSync(file) ? parseEnv(readFileSync(file, 'utf8')) : {}
  return { ...fromFile, ...process.env }
}

/**
 * Apply every pending migration in database/migrations to the test database (DB_TEST_DATABASE).
 * Call it in `beforeAll`, before `app.boot()`.
 *
 * @example
 * beforeAll(async () => {
 *   await migrateTestDatabase()
 *   await app.boot()
 * })
 */
export async function migrateTestDatabase(): Promise<void> {
  const env = readEnv()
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
  const settings = migrationSettings(databaseSettings({ ...env, DB_DATABASE: test }, ROOT))
  const connection = await openDatabase(settings, { forMigrations: { lockTimeoutMs: 10_000 } })
  try {
    await runMigrations(connection, await replayInSandbox(join(ROOT, 'database', 'migrations')))
  } finally {
    await connection.close()
  }
}
