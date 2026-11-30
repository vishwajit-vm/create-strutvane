/**
 * Reading what the framework says when it connects to "your own" database server, and the exact
 * SQL that creates a missing database.
 *
 * Why this exists: the framework has no command that creates a database or its roles (checked
 * against `@strutvane/framework` branch `v2/app-runtime` cd6f01e, `node strut help --json`; see
 * `test/fixtures/framework-commands.ts`). So for your own server the installer only CHECKS the
 * connection, with the framework command that opens the very connection `migrate` uses:
 * `node strut migrate:status --json`. When the database is missing, or the login may not use it,
 * setup stops (fail closed) and prints the SQL an administrator runs once; it never guesses.
 *
 * The framework reports a driver error as `internal_error` with the driver's own message in the
 * `--json` envelope, so the failure is recognised by the well-known server messages (checked for
 * real against MySQL 8.4 and PostgreSQL 18 on 2026-11-27):
 * - MySQL / MariaDB: `Unknown database 'x'` (ER_BAD_DB_ERROR, 1049),
 *   `Access denied for user 'u'@'h' to database 'x'` (ER_DBACCESS_DENIED_ERROR, 1044: missing, or
 *   no rights on it), `Access denied for user 'u'@'h' (using password: YES)` (1045: the login);
 * - PostgreSQL: `database "x" does not exist` (3D000), `password authentication failed for user`
 *   (28P01), `no pg_hba.conf entry` (28000).
 *
 * @module
 */

/** The `--json` envelope every framework command prints (only the parts read here). */
export interface CommandEnvelope {
  readonly ok: boolean
  readonly exitCode?: number
  readonly error?: { readonly code?: string; readonly message?: string }
}

/** What a failed connection check means for the person installing. */
export type ConnectionProblem =
  | {
      /** The database does not exist, or this login has no rights on it: an administrator's SQL fixes it. */
      readonly kind: 'database-missing'
      /** The MySQL account exactly as the server names it (`'lim'@'%'`), when it said so. */
      readonly account?: string
    }
  | { readonly kind: 'login-refused' }
  | { readonly kind: 'other'; readonly detail: string }

/**
 * The framework's `--json` envelope inside a command's output (stdout and stderr together), or
 * undefined when there is none (the command crashed before printing it, or it is not JSON).
 *
 * @example
 * readEnvelope('{\n  "schemaVersion": 1,\n  "ok": true\n}\n') // { schemaVersion: 1, ok: true }
 */
export function readEnvelope(output: string): CommandEnvelope | undefined {
  const start = output.search(/^\{\s*$/m)
  if (start === -1) return undefined
  const end = output.indexOf('\n}', start)
  if (end === -1) return undefined
  try {
    const parsed: unknown = JSON.parse(output.slice(start, end + 2))
    if (typeof parsed !== 'object' || parsed === null || !('ok' in parsed)) return undefined
    return parsed as CommandEnvelope
  } catch {
    return undefined
  }
}

const DATABASE_MISSING =
  /Unknown database|ER_BAD_DB_ERROR|database "[^"]*" does not exist|\b3D000\b/i
const DATABASE_FORBIDDEN = /Access denied for user ('[^']*'@'[^']*') to database/i
const LOGIN_REFUSED =
  /Access denied for user|ER_ACCESS_DENIED_ERROR|password authentication failed|\b28P01\b|no pg_hba\.conf entry/i

/**
 * Classify a failed `node strut migrate:status --json` run. Order matters: MySQL's "access denied
 * ... to database" is about the database (missing, or no rights on it), not about the password.
 *
 * @example
 * connectionProblem("Unexpected error: Unknown database 'acme'") // { kind: 'database-missing' }
 */
export function connectionProblem(output: string): ConnectionProblem {
  const envelope = readEnvelope(output)
  const text = envelope?.error?.message ?? output
  const forbidden = DATABASE_FORBIDDEN.exec(text)
  if (forbidden?.[1] !== undefined) return { kind: 'database-missing', account: forbidden[1] }
  if (DATABASE_MISSING.test(text)) return { kind: 'database-missing' }
  if (LOGIN_REFUSED.test(text)) return { kind: 'login-refused' }
  return { kind: 'other', detail: text.replace(/^Unexpected error:\s*/, '').trim() }
}

/** A MySQL identifier in backticks (a backtick inside is doubled). */
function mysqlIdentifier(name: string): string {
  return `\`${name.replaceAll('`', '``')}\``
}

/** A PostgreSQL identifier in double quotes (a quote inside is doubled). */
function postgresIdentifier(name: string): string {
  return `"${name.replaceAll('"', '""')}"`
}

/** A MySQL account `'user'@'host'` (quotes inside are doubled). */
function mysqlAccount(user: string, host: string): string {
  return `'${user.replaceAll("'", "''")}'@'${host.replaceAll("'", "''")}'`
}

/** Administrator logins that may already do everything, so no GRANT line is needed for them. */
const ADMIN_LOGINS: Readonly<Record<'mysql' | 'postgres', string>> = {
  mysql: 'root',
  postgres: 'postgres',
}

/**
 * The SQL an administrator runs once so the app can use its databases: one line per database
 * (the app's and the test database), safe to run again. MySQL gets `IF NOT EXISTS` and a GRANT
 * for a login that is not `root` (on the exact account the server named, else `'user'@'%'`);
 * PostgreSQL has no `IF NOT EXISTS` for databases, so its line makes the login the owner instead.
 *
 * @example
 * createDatabaseSql('mysql', ['acme', 'acme_test'], 'root')
 * // ['CREATE DATABASE IF NOT EXISTS `acme` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;', ...]
 */
export function createDatabaseSql(
  database: 'mysql' | 'postgres',
  names: readonly string[],
  user: string,
  account?: string,
): string[] {
  const unique = [...new Set(names.filter((name) => name !== ''))]
  if (database === 'postgres') {
    const owner =
      user === '' || user === ADMIN_LOGINS.postgres ? '' : ` OWNER ${postgresIdentifier(user)}`
    return unique.map((name) => `CREATE DATABASE ${postgresIdentifier(name)}${owner};`)
  }
  const grantTo =
    user === '' || user === ADMIN_LOGINS.mysql ? undefined : (account ?? mysqlAccount(user, '%'))
  return unique.map(
    (name) =>
      `CREATE DATABASE IF NOT EXISTS ${mysqlIdentifier(name)} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;${
        grantTo === undefined
          ? ''
          : ` GRANT ALL PRIVILEGES ON ${mysqlIdentifier(name)}.* TO ${grantTo};`
      }`,
  )
}
