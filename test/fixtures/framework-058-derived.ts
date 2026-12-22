/**
 * DERIVED, not captured: framework 0.5.8 output for the cases that need a live database server,
 * built 2026-12-23 from the framework's own source at the published 0.5.8 commit (d4cbe72):
 * `src/console/framework/messages.ts` (the catalog's `cli.error.database_login_failed` and its
 * hint), `src/database/connection-errors.ts` (a refused login shows only the driver's code plus
 * "(driver message not shown)"; `keys` are the login's keys), `src/console/framework/errors.ts`
 * (`data` of each code; `database_permission_denied` gains `grants` and `grantsFor`) and the
 * `--json` envelope as the captured fixtures print it (`JSON.stringify(…, null, 2)`). Docker
 * Desktop on the capture computer stopped answering that night, so no PostgreSQL or MySQL server
 * could be started: re-capture these when one can.
 *
 * `test/command-failure-058.test.ts` reads them.
 */
import type { CapturedRun } from './framework-output.ts'

/** The `--json` envelope of a failed command, as the framework prints it. */
function envelope(
  command: string,
  exitCode: number,
  data: Readonly<Record<string, unknown>>,
  error: Readonly<Record<string, unknown>>,
): string {
  const body = { schemaVersion: 1, ok: false, command, exitCode, data, error, warnings: [] }
  return `${JSON.stringify(body, null, 2)}\n`
}

const LOGIN_HINT = (keys: string): string =>
  `Check the user name and password in ${keys} in .env (the account must exist on the server and be allowed to sign in from this machine), then run the command again.`

/** PostgreSQL, a wrong password (SQLSTATE 28P01), `--json`. */
export const PGSQL_WRONG_PASSWORD_STATUS_JSON_058: CapturedRun = {
  command: 'node strut migrate:status --json',
  code: 5,
  output: envelope(
    'migrate:status',
    5,
    {
      code: 'database_login_failed',
      engine: 'pgsql',
      where: '127.0.0.1:5432',
      user: 'app_user',
      keys: 'DB_USERNAME / DB_PASSWORD',
    },
    {
      code: 'database_login_failed',
      message:
        'The PostgreSQL server at 127.0.0.1:5432 refused the login for user "app_user": 28P01 (driver message not shown)',
      hint: LOGIN_HINT('DB_USERNAME / DB_PASSWORD'),
    },
  ),
}

/** PostgreSQL, no such role or no pg_hba.conf entry (SQLSTATE 28000), human output. */
export const PGSQL_NO_ROLE_MIGRATE_058: CapturedRun = {
  command: 'node strut migrate --seed',
  code: 5,
  output: `Database: pgsql://app_owner@127.0.0.1:5432/acme (TLS: prefer)
error The PostgreSQL server at 127.0.0.1:5432 refused the login for user "app_owner": 28000 (driver message not shown)
hint: ${LOGIN_HINT('DB_MIGRATION_USERNAME / DB_MIGRATION_PASSWORD')}
`,
}

/** MySQL, a wrong password (errno 1045), `--json`, migrations signing in with their own login. */
export const MYSQL_WRONG_PASSWORD_STATUS_JSON_058: CapturedRun = {
  command: 'node strut migrate:status --json',
  code: 5,
  output: envelope(
    'migrate:status',
    5,
    {
      code: 'database_login_failed',
      engine: 'mysql',
      where: '127.0.0.1:3306',
      user: 'app_owner',
      keys: 'DB_MIGRATION_USERNAME / DB_MIGRATION_PASSWORD',
    },
    {
      code: 'database_login_failed',
      message:
        'The MySQL server at 127.0.0.1:3306 refused the login for user "app_owner": ER_ACCESS_DENIED_ERROR (errno 1045) (driver message not shown)',
      hint: LOGIN_HINT('DB_MIGRATION_USERNAME / DB_MIGRATION_PASSWORD'),
    },
  ),
}

/** MariaDB, root without a password over a socket-only account (errno 1698), human output. */
export const MARIADB_NO_PASSWORD_LOGIN_MIGRATE_058: CapturedRun = {
  command: 'node strut migrate --seed',
  code: 5,
  output: `Database: mariadb://root@127.0.0.1:3306/acme (TLS: prefer)
error The MariaDB server at 127.0.0.1:3306 refused the login for user "root": errno 1698 (driver message not shown)
hint: ${LOGIN_HINT('DB_USERNAME / DB_PASSWORD')}
`,
}

const MIGRATION_GRANT_HINT =
  "Migrations need an account that owns the schema: set DB_MIGRATION_USERNAME / DB_MIGRATION_PASSWORD to a role that owns the database: node strut migrate, migrate:* and db:seed then run as that role, and DB_USERNAME stays the app's role, which owns nothing (see .env.example). Or, to let the app's own account migrate, run as an account that may grant (for example root): GRANT CREATE, ALTER, DROP, INDEX, REFERENCES, SELECT, INSERT, UPDATE, DELETE ON `acme`.* TO 'app_user'@'%';"

/** MySQL, no rights on the database (errno 1044), `--json` with 0.5.8's `grants`/`grantsFor`. */
export const MYSQL_NO_RIGHTS_STATUS_JSON_058: CapturedRun = {
  command: 'node strut migrate:status --json',
  code: 5,
  output: envelope(
    'migrate:status',
    5,
    {
      code: 'database_permission_denied',
      message:
        "MySQL refused the role \"app_user\" on database \"acme\": Access denied for user 'app_user'@'%' to database 'acme'",
      hint: MIGRATION_GRANT_HINT,
      grants: [
        "GRANT CREATE, ALTER, DROP, INDEX, REFERENCES, SELECT, INSERT, UPDATE, DELETE ON `acme`.* TO 'app_user'@'%';",
      ],
      grantsFor: 'runtime',
    },
    {
      code: 'database_permission_denied',
      message: `MySQL refused the role "app_user" on database "acme": Access denied for user 'app_user'@'%' to database 'acme'\n  → ${MIGRATION_GRANT_HINT}`,
    },
  ),
}

/** PostgreSQL, the migration role without CREATE on schema public, `--json`, `grantsFor: migration`. */
export const PGSQL_MIGRATION_ROLE_NO_CREATE_JSON_058: CapturedRun = {
  command: 'node strut migrate --seed --json',
  code: 5,
  output: envelope(
    'migrate',
    5,
    {
      code: 'database_permission_denied',
      message:
        'PostgreSQL refused the migration role "app_owner" on database "acme": permission denied for schema public',
      hint: 'Run as a superuser or the database owner (psql): GRANT USAGE, CREATE ON SCHEMA "public" TO "app_owner"; Then run the command again, or set DB_MIGRATION_USERNAME to a role that already owns the database.',
      grants: ['GRANT USAGE, CREATE ON SCHEMA "public" TO "app_owner";'],
      grantsFor: 'migration',
    },
    {
      code: 'database_permission_denied',
      message:
        'PostgreSQL refused the migration role "app_owner" on database "acme": permission denied for schema public\n  → Run as a superuser or the database owner (psql): GRANT USAGE, CREATE ON SCHEMA "public" TO "app_owner"; Then run the command again, or set DB_MIGRATION_USERNAME to a role that already owns the database.',
    },
  ),
}
