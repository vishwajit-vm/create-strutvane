/**
 * What setup says about the rights of your own server's login (acceptance B-14, B-15):
 * - a login that connects but may not use the database or create tables gets the exact SQL that
 *   grants the rights, never the framework's "Unexpected error … report the bug";
 * - the PostgreSQL row-level-security warning is given only when the app's role really bypasses
 *   it (superuser or `BYPASSRLS`), as `node strut security:check` finds, and in its words.
 *
 * Used by the database step (`migrate:status --json`) and the migrate step (`migrate --seed`):
 * on PostgreSQL 15+ a login with CONNECT but no CREATE on schema `public` passes the first and
 * fails the second.
 *
 * @module
 */
import { parseEnv } from '../env-file.ts'
import { DATABASE_LABELS } from '../options.ts'
import { readEnvFile } from './env-io.ts'
import {
  type ConnectionProblem,
  frameworkDenial,
  grantSql,
  readEnvelope,
} from './own-server-check.ts'
import { failed, retryHint, type StepContext, type StepOutcome } from './types.ts'

/**
 * The login `migrate`, `migrate:*` and `db:seed` use: `DB_MIGRATION_USERNAME` when set (the owner
 * role of the `.env` recipe), else `DB_USERNAME`.
 *
 * @example
 * migrationLogin(new Map([['DB_USERNAME', 'app']])) // 'app'
 */
export function migrationLogin(env: ReadonlyMap<string, string>): string {
  const owner = env.get('DB_MIGRATION_USERNAME') ?? ''
  return owner !== '' ? owner : (env.get('DB_USERNAME') ?? '')
}

/**
 * The failure for a login without rights: what the server refused, and the SQL an administrator
 * runs once (one line per database: the app's and the test database). `undefined` when the
 * problem is not a missing right (or the app uses SQLite).
 *
 * @example
 * permissionFailure(context, { kind: 'permission-denied', what: 'schema public' })
 * // failed('database-sql', 'PostgreSQL: user "c2app_user" connects, but may not use schema public …', …, ['ALTER DATABASE …'])
 */
export function permissionFailure(
  context: StepContext,
  problem: ConnectionProblem,
): StepOutcome | undefined {
  if (problem.kind !== 'permission-denied' || context.options.database === 'sqlite')
    return undefined
  const env = parseEnv(readEnvFile(context.directory))
  const server = context.options.database === 'postgres' ? 'postgres' : 'mysql'
  const label = DATABASE_LABELS[context.options.database]
  const user = migrationLogin(env)
  const names = [env.get('DB_DATABASE') ?? '', env.get('DB_TEST_DATABASE') ?? '']
  // The owner-role recipe keeps the app's login from owning tables (row-level security applies
  // to it): offered as the alternative when it is not in use yet.
  const ownerRole =
    server === 'postgres' && (env.get('DB_MIGRATION_USERNAME') ?? '') === ''
      ? ' Or keep DB_USERNAME a plain role and set DB_MIGRATION_USERNAME / DB_MIGRATION_PASSWORD to an owner role instead (the comment above them in .env shows how).'
      : ''
  return failed(
    'database-sql',
    `${label}: user "${user}" can sign in, but may not use ${problem.what}, so migrations cannot create the app's tables. Strutvane creates no roles or rights: an administrator runs this once (for example in phpMyAdmin, HeidiSQL or psql):`,
    `${retryHint(context, 'Run it')}${ownerRole}`,
    grantSql(server, names, user, problem.account),
  )
}

/**
 * The failure for the framework's own `database_permission_denied` (framework 0.5.6+, exit code
 * 5): its message, the statements from its hint one per line, and its hint followed by the command
 * that continues setup. `undefined` when the output holds no such report (an older framework):
 * the caller then falls back to {@link permissionFailure}.
 *
 * Why the framework's words win over the installer's own SQL: the framework knows which role ran
 * the command (`DB_MIGRATION_USERNAME` or the app's runtime role) and offers the app's runtime
 * role nothing beyond CONNECT (ADR-0007 rule 4); its hint then leads with the owner-role setup.
 * The installer's {@link grantSql} would make that role the database owner.
 *
 * @example
 * frameworkPermissionFailure(context, output)
 * // failed('database-sql', 'PostgreSQL refused the role "app" …', 'Migrations need … Do that, then run: npm run setup', ['GRANT CONNECT …'])
 */
export function frameworkPermissionFailure(
  context: StepContext,
  output: string,
): StepOutcome | undefined {
  const denial = frameworkDenial(output)
  if (denial === undefined) return undefined
  const env = parseEnv(readEnvFile(context.directory))
  const database = env.get('DB_DATABASE') ?? ''
  const test = env.get('DB_TEST_DATABASE') ?? ''
  // The framework speaks about the database the command used; npm test uses the test database.
  const testNote =
    test === '' || test === database
      ? ''
      : ` The test database ${test} (DB_TEST_DATABASE) needs the same rights for npm test.`
  const sentence = (text: string): string => (/[.!?]$/.test(text) ? text : `${text}.`)
  return failed(
    'database-sql',
    `${sentence(denial.message)} Strutvane creates no roles or rights: ${
      denial.statements.length === 0
        ? 'the hint below says what to change.'
        : `an administrator runs this once${
            denial.grantsFor === undefined
              ? ''
              : denial.grantsFor === 'migration'
                ? " for the migrations' login (DB_MIGRATION_USERNAME)"
                : " for the app's own login (DB_USERNAME)"
          } (for example in phpMyAdmin, HeidiSQL or psql):`
    }`,
    `${sentence(denial.hint)}${testNote} ${retryHint(context, 'Do that')}`,
    denial.statements,
  )
}

/** The hedged warning, for when the role could not be checked. */
export const RLS_ROLE_HEDGE =
  'PostgreSQL row-level security does not apply to a superuser or a role with BYPASSRLS: if DB_USERNAME is one, only the ORM tenant scope keeps teams apart. Use a plain role for the app (node strut security:check checks it).'

/**
 * The row-level-security warning for a teams app on your own PostgreSQL, from
 * `node strut security:check --json` (its `database-role:<connection>` finding):
 * - the role bypasses row-level security → that finding's detail, said plainly;
 * - it does not → no warning (acceptance B-15: the warning used to be printed for a plain role too);
 * - the check could not tell (no finding, unreadable output) → the hedged {@link RLS_ROLE_HEDGE}.
 *
 * @example
 * await rlsRoleWarning(context, ['secret']) // undefined for a plain role
 */
export async function rlsRoleWarning(
  context: StepContext,
  redact: readonly string[],
): Promise<string | undefined> {
  let output = ''
  try {
    output = (
      await context.spawn({
        command: context.execPath,
        args: ['strut.js', 'security:check', '--json'],
        cwd: context.directory,
        logFile: context.logFile,
        redact,
      })
    ).output
  } catch {
    return RLS_ROLE_HEDGE
  }
  const finding = roleFinding(output)
  if (finding === undefined || finding.status === 'skip') return RLS_ROLE_HEDGE
  if (finding.status === 'pass') return undefined
  const detail = redact.reduce(
    (text, secret) => text.replaceAll(secret, '[redacted]'),
    finding.detail,
  )
  return `PostgreSQL row-level security does NOT protect this app's data: ${detail} Until that is fixed, only the ORM tenant scope keeps teams apart.`
}

/** One `security:check` finding, as much as is read here. */
interface Finding {
  readonly check: string
  readonly status: string
  readonly detail: string
}

/** The `database-role:*` finding of the default connection in `security:check --json` output. */
function roleFinding(output: string): Finding | undefined {
  const data = readEnvelope(output)?.data
  const findings: unknown =
    typeof data === 'object' && data !== null ? Reflect.get(data, 'findings') : undefined
  if (!Array.isArray(findings)) return undefined
  const all = findings.filter(
    (item): item is Finding =>
      typeof item === 'object' &&
      item !== null &&
      typeof Reflect.get(item, 'check') === 'string' &&
      typeof Reflect.get(item, 'status') === 'string' &&
      typeof Reflect.get(item, 'detail') === 'string',
  )
  return (
    all.find((item) => item.check === 'database-role:default') ??
    all.find((item) => item.check.startsWith('database-role:'))
  )
}
