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
 * A login that connects but lacks rights (acceptance B-14) used to end in the framework's
 * "Unexpected error … report the bug": PostgreSQL `permission denied for database "x"` (42501, no
 * CONNECT) or `permission denied for schema public` (42501, no CREATE; the default since
 * PostgreSQL 15), MySQL `CREATE command denied to user 'u'@'h' for table 'x'` (1142). Those
 * now get the SQL that grants the rights ({@link grantSql}).
 *
 * @module
 */

/**
 * The `--json` envelope every framework command prints (only the parts read here), checked field
 * by field ({@link readEnvelope}): what is here has the type it says.
 */
export interface CommandEnvelope {
  readonly ok: boolean
  readonly exitCode?: number
  /**
   * The problem, only when `ok` is `false` and the envelope has an `error` key. Each field is kept
   * only when it is a string; an `error` that is not an object is `{}`, a failure that names
   * nothing (never mistaken for "no error").
   */
  readonly error?: {
    readonly code?: string
    readonly message?: string
    readonly hint?: string
    /** The issues list, unchecked: readers check each entry. */
    readonly issues?: unknown
  }
  /** `data`, unchecked: readers check what they take from it. */
  readonly data?: unknown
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
  | {
      /** The login connects, but may not use the database or create tables in it. */
      readonly kind: 'permission-denied'
      /** What the server refused: `database "c2app"`, `schema public`, `CREATE on table x`. */
      readonly what: string
      /** The MySQL account exactly as the server names it, when it said so. */
      readonly account?: string
    }
  | { readonly kind: 'other'; readonly detail: string }

/** Where an envelope may start: a line that is just `{`. */
const ENVELOPE_START = /^\{\s*$/gm

/**
 * The framework's `--json` envelope inside a command's output (stdout and stderr together), or
 * undefined when there is none (the command crashed before printing it, or it is not JSON).
 *
 * The LAST block shaped like an envelope wins (a `{ … }` printed earlier, for example by an app's
 * own code while booting, is not the command's answer), and it must have a boolean `ok`. Its
 * fields are checked, not trusted (see {@link CommandEnvelope}).
 *
 * @example
 * readEnvelope('{\n  "schemaVersion": 1,\n  "ok": true\n}\n') // { ok: true }
 */
export function readEnvelope(output: string): CommandEnvelope | undefined {
  const starts = [...output.matchAll(ENVELOPE_START)].map((match) => match.index)
  for (const start of starts.reverse()) {
    const envelope = envelopeAt(output, start)
    if (envelope !== undefined) return envelope
  }
  return undefined
}

/** The envelope whose `{` line starts at `start`, checked; `undefined` when it is not one. */
function envelopeAt(output: string, start: number): CommandEnvelope | undefined {
  const end = output.indexOf('\n}', start)
  if (end === -1) return undefined
  let parsed: unknown
  try {
    parsed = JSON.parse(output.slice(start, end + 2))
  } catch {
    return undefined
  }
  if (typeof parsed !== 'object' || parsed === null) return undefined
  const ok: unknown = Reflect.get(parsed, 'ok')
  if (typeof ok !== 'boolean') return undefined
  const exitCode: unknown = Reflect.get(parsed, 'exitCode')
  const data: unknown = Reflect.get(parsed, 'data')
  const error =
    ok === false && 'error' in parsed ? problemOf(Reflect.get(parsed, 'error')) : undefined
  return {
    ok,
    ...(typeof exitCode === 'number' ? { exitCode } : {}),
    ...(error === undefined ? {} : { error }),
    ...(data === undefined ? {} : { data }),
  }
}

/** `error`'s string fields (and its issues, unchecked); `{}` when it is not an object. */
function problemOf(error: unknown): NonNullable<CommandEnvelope['error']> {
  if (typeof error !== 'object' || error === null || Array.isArray(error)) return {}
  const text = (name: string): Record<string, string> => {
    const value: unknown = Reflect.get(error, name)
    return typeof value === 'string' ? { [name]: value } : {}
  }
  const issues: unknown = Reflect.get(error, 'issues')
  return {
    ...text('code'),
    ...text('message'),
    ...text('hint'),
    ...(issues === undefined ? {} : { issues }),
  }
}

const DATABASE_MISSING =
  /Unknown database|ER_BAD_DB_ERROR|database "[^"]*" does not exist|\b3D000\b/i
const DATABASE_FORBIDDEN = /Access denied for user ('[^']*'@'[^']*') to database/i
/** PostgreSQL 42501 (insufficient_privilege) on the database or a schema. */
const POSTGRES_DENIED = /permission denied for (database "[^"]*"|schema \S+)/i
/** MySQL 1142 / 1143: a statement or column denied on a table. */
const MYSQL_DENIED =
  /(\w+) command denied to user ('[^']*'@'[^']*') for (?:table|column) [`']?([^`'\s]+)/i
/** A refused login in the driver's words (PostgreSQL 28P01 / 28000, MySQL 1045). */
export const LOGIN_REFUSED: RegExp =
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
  // Framework 0.5.8+ names a refused login by code (PostgreSQL 28P01/28000, MySQL 1045/1698),
  // and its message shows only the driver's code, so the code is read before the words.
  if (envelope?.error?.code === 'database_login_failed') return { kind: 'login-refused' }
  if (envelope?.error?.code === 'database_unreachable')
    return { kind: 'other', detail: envelope.error.message ?? '' }
  const text = envelope?.error?.message ?? output
  const forbidden = DATABASE_FORBIDDEN.exec(text)
  if (forbidden?.[1] !== undefined) return { kind: 'database-missing', account: forbidden[1] }
  if (DATABASE_MISSING.test(text)) return { kind: 'database-missing' }
  const postgres = POSTGRES_DENIED.exec(text)
  if (postgres?.[1] !== undefined) return { kind: 'permission-denied', what: postgres[1] }
  const mysql = MYSQL_DENIED.exec(text)
  if (mysql?.[1] !== undefined && mysql[2] !== undefined) {
    return {
      kind: 'permission-denied',
      what: `${mysql[1].toUpperCase()} on table ${mysql[3] ?? ''}`.trim(),
      account: mysql[2],
    }
  }
  if (LOGIN_REFUSED.test(text)) return { kind: 'login-refused' }
  return { kind: 'other', detail: text.replace(/^Unexpected error:\s*/, '').trim() }
}

/**
 * The framework's stable code for a login that connects but lacks the rights a command needs
 * (`@strutvane/framework` 0.5.6+, `DatabaseAccessError`; acceptance B-14). The CLI exits with its
 * database code ({@link EXIT_DATABASE}) and gives the GRANT to run in the hint.
 */
export const PERMISSION_DENIED_CODE = 'database_permission_denied'

/** The exit code `node strut` uses for a database error such as a missing GRANT (`EXIT.DATABASE`). */
export const EXIT_DATABASE = 5

/**
 * What the framework said about a missing right: its message (engine, role, database and the
 * driver's words), its hint (what to run, or the owner role to set up) and the SQL statements
 * named in that hint, ready to show one per line.
 */
export interface FrameworkDenial {
  readonly message: string
  readonly hint: string
  readonly statements: readonly string[]
  /**
   * Whose rights the statements give (`data.grantsFor`, framework 0.5.8+): the app's own login
   * (`runtime`, DB_USERNAME) or the migrations' login (`migration`, DB_MIGRATION_USERNAME).
   * Only from the `--json` envelope, and only with the framework's own `data.grants`.
   */
  readonly grantsFor?: 'runtime' | 'migration'
}

/** Terminal colour codes, removed before the human output is read. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: matching the ESC of ANSI colour codes is the point
const ANSI = /\u001b\[[0-9;]*m/g

/**
 * The framework's human rendering of a `DatabaseAccessError`: `error <message>` then
 * `  → <hint>` (framework `toFailure` puts both in the message, which the CLI prints after
 * "error"). The message always reads "<engine> refused (the migration role|the role) …".
 */
const HUMAN_DENIAL =
  /^(?:error\s+)?((?:PostgreSQL|MySQL|MariaDB) refused (?:the migration role|the role) "[^\n]*)\r?\n[ \t]*→[ \t]*([^\r\n]+)/m

/** Where a statement starts in the framework's hint: `GRANT …` or `ALTER TABLE …`, in capitals. */
const STATEMENT_START = /\b(?:GRANT|ALTER TABLE)\s/g

/** The quote characters SQL uses: strings, PostgreSQL identifiers, MySQL identifiers. */
const QUOTES = new Set(["'", '"', '`'])

/**
 * The SQL statements in the framework's hint, quote-aware: a statement runs from `GRANT` or
 * `ALTER TABLE` to the first `;` outside quotes, where a quote character inside quotes is
 * doubled (`"a""b"`, `` `a``b` ``, `'o''brien'`). Fails closed: when any statement does not end
 * cleanly (an unclosed quote, no `;`), it returns `[]`, and only the hint text is shown, never a
 * statement cut in the wrong place.
 *
 * @example
 * hintStatements('Run as a superuser (psql): GRANT CONNECT ON DATABASE "a;b" TO "app"; Then …')
 * // ['GRANT CONNECT ON DATABASE "a;b" TO "app";']
 */
export function hintStatements(hint: string): readonly string[] {
  const statements: string[] = []
  let from = 0
  for (;;) {
    STATEMENT_START.lastIndex = from
    const start = STATEMENT_START.exec(hint)
    if (start === null) return statements
    const end = statementEnd(hint, start.index)
    if (end === undefined) return []
    const statement = hint.slice(start.index, end + 1)
    if (!allowedStatement(statement)) return []
    statements.push(statement)
    from = end + 1
  }
}

/**
 * Only the two forms the framework writes are ever shown as SQL to run: `GRANT … TO …;` and
 * `ALTER TABLE … OWNER TO …;`, read with every quoted part blanked out, so a quoted name cannot
 * supply the keywords. Anything else (another `ALTER TABLE`, a statement hidden behind `GRANT`'s
 * first word) means the hint is shown alone.
 */
function allowedStatement(statement: string): boolean {
  const bare = statement.replace(/'(?:[^']|'')*'|"(?:[^"]|"")*"|`(?:[^`]|``)*`/g, 'x')
  return (
    /^GRANT\s[^;]*\sTO\s[^;]+;$/.test(bare) || /^ALTER TABLE\s[^;]+\sOWNER TO\s[^;]+;$/.test(bare)
  )
}

/** The index of the `;` that ends the statement starting at `from`, outside quotes; or `undefined`. */
function statementEnd(text: string, from: number): number | undefined {
  let quote: string | undefined
  for (let index = from; index < text.length; index += 1) {
    const char = text.charAt(index)
    if (quote === undefined) {
      if (char === ';') return index
      if (QUOTES.has(char)) quote = char
    } else if (char === quote) {
      // A doubled quote stays inside; a single one closes.
      if (text.charAt(index + 1) === quote) index += 1
      else quote = undefined
    }
  }
  return undefined
}

/**
 * The statements to show: the framework's own `data.grants` when its `--json` envelope has them
 * (each a string that {@link hintStatements} reads as exactly itself), else the ones in the hint.
 * Framework 0.5.6 and 0.5.7 send none, so the hint is read (framework issue #59 asks for them).
 */
function deniedStatements(grants: unknown, hint: string): readonly string[] {
  if (Array.isArray(grants) && grants.length > 0) {
    const clean = grants.every(
      (grant): grant is string =>
        typeof grant === 'string' && hintStatements(grant).join('') === grant.trim(),
    )
    if (clean) return grants.map((grant: string) => grant.trim())
  }
  return hintStatements(hint)
}

/**
 * The framework's own report of a missing right (`database_permission_denied`, framework 0.5.6+),
 * read from a `--json` envelope or from the human output; `undefined` for anything else (an older
 * framework, another error). Why prefer it over {@link connectionProblem}: the framework knows
 * which role ran the command and gives only rights that are safe for it. The app's runtime role
 * is never offered CREATE or ownership (ADR-0007 rule 4: an owner can switch row-level security
 * off); the hint then says to set `DB_MIGRATION_USERNAME` instead.
 *
 * @example
 * frameworkDenial('error PostgreSQL refused the role "app" on database "crm": permission denied for database "crm"\n  → Migrations need …')
 * // { message: 'PostgreSQL refused the role "app" …', hint: 'Migrations need …', statements: [] }
 */
export function frameworkDenial(output: string): FrameworkDenial | undefined {
  const envelope = readEnvelope(output)
  if (envelope !== undefined) {
    if (envelope.error?.code !== PERMISSION_DENIED_CODE) return undefined
    const data = envelope.data
    const field = (name: string): string | undefined => {
      const value: unknown =
        typeof data === 'object' && data !== null ? Reflect.get(data, name) : undefined
      return typeof value === 'string' && value !== '' ? value : undefined
    }
    // `data` holds message and hint apart; `error.message` is both, joined by "→".
    const [joinedMessage = '', joinedHint = ''] = (envelope.error.message ?? '').split(/\n\s*→\s*/)
    const grants: unknown =
      typeof data === 'object' && data !== null ? Reflect.get(data, 'grants') : undefined
    const grantsFor = field('grantsFor')
    const found = denial(field('message') ?? joinedMessage, field('hint') ?? joinedHint, grants)
    // Only said when the statements shown are the framework's own grants it describes.
    return found !== undefined &&
      (grantsFor === 'runtime' || grantsFor === 'migration') &&
      Array.isArray(grants) &&
      found.statements.length > 0 &&
      found.statements.length === grants.length
      ? { ...found, grantsFor }
      : found
  }
  const match = HUMAN_DENIAL.exec(output.replace(ANSI, ''))
  return match?.[1] === undefined || match[2] === undefined ? undefined : denial(match[1], match[2])
}

function denial(message: string, hint: string, grants?: unknown): FrameworkDenial | undefined {
  const text = message.trim()
  const fix = hint.trim()
  if (text === '' || fix === '') return undefined
  return { message: text, hint: fix, statements: deniedStatements(grants, fix) }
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

/**
 * The SQL an administrator runs once so a login that connects may also use its databases and
 * create the app's tables (acceptance B-14), one line per database, safe to run again:
 * - PostgreSQL: make the login the database's owner. That gives CONNECT, and since PostgreSQL 15
 *   the `public` schema belongs to the database owner, so CREATE there too: one line that works
 *   from any database, unlike `GRANT … ON SCHEMA public`, which only applies to the database you
 *   are connected to. It is also what {@link createDatabaseSql} does for a new database.
 * - MySQL / MariaDB: `GRANT ALL PRIVILEGES` on each database, to the exact account the server
 *   named (else `'user'@'%'`).
 *
 * `user` is the login migrations use: `DB_MIGRATION_USERNAME`, else `DB_USERNAME`.
 *
 * @example
 * grantSql('postgres', ['c2app', 'c2app_test'], 'c2app_user')
 * // ['ALTER DATABASE "c2app" OWNER TO "c2app_user";', 'ALTER DATABASE "c2app_test" OWNER TO "c2app_user";']
 */
export function grantSql(
  database: 'mysql' | 'postgres',
  names: readonly string[],
  user: string,
  account?: string,
): string[] {
  const unique = [...new Set(names.filter((name) => name !== ''))]
  if (database === 'postgres') {
    return unique.map(
      (name) => `ALTER DATABASE ${postgresIdentifier(name)} OWNER TO ${postgresIdentifier(user)};`,
    )
  }
  const to = account ?? mysqlAccount(user, '%')
  return unique.map((name) => `GRANT ALL PRIVILEGES ON ${mysqlIdentifier(name)}.* TO ${to};`)
}
