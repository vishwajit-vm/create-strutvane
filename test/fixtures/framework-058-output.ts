/**
 * Real output of `@strutvane/framework` 0.5.8, captured 2026-12-23 from an app this installer
 * generated (`--db mysql --no-docker`, then `npm install @strutvane/framework@0.5.8`, and `pg`
 * for the PostgreSQL runs), one run per engine with `DB_CONNECTION` set to `mysql`, `mariadb`,
 * `pgsql` or `sqlite`:
 *
 * - a server that does not answer (a port nothing listens on): `database_unreachable`, exit 5,
 *   `data.keys` "DB_HOST / DB_PORT";
 * - a SQLite file whose folder does not exist: `database_unreachable` (the SQLite variant),
 *   `data.keys` "DB_DATABASE";
 * - a host name that does not resolve (`getaddrinfo ENOTFOUND`), captured with an unresolvable
 *   name renamed to `db`: what the driver says inside the app container when Docker's DNS no
 *   longer knows the `db` service.
 *
 * Captured 2026-12-27 (Docker answered again), the cases that need a live server, from a
 * fresh app of this installer (`--db mysql --no-docker`, framework 0.5.8 + auth 0.5.6 from npm,
 * `pg` 8.23.1 added): a refused login on PostgreSQL (28P01; 28000 from a `reject` line in
 * pg_hba.conf), MySQL (1045) and MariaDB (1698: root limited to the server's socket), and a missing
 * GRANT with 0.5.8's `grants` / `grantsFor` (MySQL 1044 for the app's login, PostgreSQL schema
 * CREATE for the migrations' login). These were DERIVED from the framework's source on
 * 2026-12-23; the capture matched them except MariaDB 1698, whose driver code the framework
 * prints as `ER_ACCESS_DENIED_NO_PASSWORD_ERROR (errno 1698)`. Every fixture here is captured.
 *
 * Redacted: the project folder (now `C:\projects\acme`). Ports are the ones Docker picked.
 * stdout then stderr, as the CLI wrote them; `NO_COLOR=1`.
 *
 * `test/command-failure-058.test.ts` reads them.
 */
import type { CapturedRun } from './framework-output.ts'

export const MYSQL_UNREACHABLE_STATUS_JSON_058: CapturedRun = {
  command: 'node strut migrate:status --json',
  code: 5,
  output:
    '{\n  "schemaVersion": 1,\n  "ok": false,\n  "command": "migrate:status",\n  "exitCode": 5,\n  "data": {\n    "code": "database_unreachable",\n    "engine": "mysql",\n    "where": "127.0.0.1:43399",\n    "keys": "DB_HOST / DB_PORT"\n  },\n  "error": {\n    "code": "database_unreachable",\n    "message": "Could not reach the MySQL server at 127.0.0.1:43399: connect ECONNREFUSED 127.0.0.1:43399",\n    "hint": "Start the database server, or point DB_HOST / DB_PORT in .env at the one that runs, then run the command again."\n  },\n  "warnings": []\n}\n',
}

export const MYSQL_UNREACHABLE_MIGRATE_058: CapturedRun = {
  command: 'node strut migrate --seed',
  code: 5,
  output:
    'Database: mysql://root@127.0.0.1:43399/acme (TLS: prefer)\nerror Could not reach the MySQL server at 127.0.0.1:43399: connect ECONNREFUSED 127.0.0.1:43399\nhint: Start the database server, or point DB_HOST / DB_PORT in .env at the one that runs, then run the command again.\n',
}

export const MARIADB_UNREACHABLE_STATUS_JSON_058: CapturedRun = {
  command: 'node strut migrate:status --json',
  code: 5,
  output:
    '{\n  "schemaVersion": 1,\n  "ok": false,\n  "command": "migrate:status",\n  "exitCode": 5,\n  "data": {\n    "code": "database_unreachable",\n    "engine": "mariadb",\n    "where": "127.0.0.1:43399",\n    "keys": "DB_HOST / DB_PORT"\n  },\n  "error": {\n    "code": "database_unreachable",\n    "message": "Could not reach the MariaDB server at 127.0.0.1:43399: connect ECONNREFUSED 127.0.0.1:43399",\n    "hint": "Start the database server, or point DB_HOST / DB_PORT in .env at the one that runs, then run the command again."\n  },\n  "warnings": []\n}\n',
}

export const MARIADB_UNREACHABLE_MIGRATE_058: CapturedRun = {
  command: 'node strut migrate --seed',
  code: 5,
  output:
    'Database: mariadb://root@127.0.0.1:43399/acme (TLS: prefer)\nerror Could not reach the MariaDB server at 127.0.0.1:43399: connect ECONNREFUSED 127.0.0.1:43399\nhint: Start the database server, or point DB_HOST / DB_PORT in .env at the one that runs, then run the command again.\n',
}

export const PGSQL_UNREACHABLE_STATUS_JSON_058: CapturedRun = {
  command: 'node strut migrate:status --json',
  code: 5,
  output:
    '{\n  "schemaVersion": 1,\n  "ok": false,\n  "command": "migrate:status",\n  "exitCode": 5,\n  "data": {\n    "code": "database_unreachable",\n    "engine": "pgsql",\n    "where": "127.0.0.1:43399",\n    "keys": "DB_HOST / DB_PORT"\n  },\n  "error": {\n    "code": "database_unreachable",\n    "message": "Could not reach the PostgreSQL server at 127.0.0.1:43399: connect ECONNREFUSED 127.0.0.1:43399",\n    "hint": "Start the database server, or point DB_HOST / DB_PORT in .env at the one that runs, then run the command again."\n  },\n  "warnings": []\n}\n',
}

export const PGSQL_UNREACHABLE_MIGRATE_058: CapturedRun = {
  command: 'node strut migrate --seed',
  code: 5,
  output:
    'Database: pgsql://postgres@127.0.0.1:43399/acme (TLS: prefer)\nerror Could not reach the PostgreSQL server at 127.0.0.1:43399: connect ECONNREFUSED 127.0.0.1:43399\nhint: Start the database server, or point DB_HOST / DB_PORT in .env at the one that runs, then run the command again.\n',
}

export const SQLITE_UNOPENABLE_STATUS_JSON_058: CapturedRun = {
  command: 'node strut migrate:status --json',
  code: 5,
  output:
    '{\n  "schemaVersion": 1,\n  "ok": false,\n  "command": "migrate:status",\n  "exitCode": 5,\n  "data": {\n    "code": "database_unreachable",\n    "engine": "sqlite",\n    "where": "C:\\\\projects\\\\acme\\\\database\\\\no-such-folder\\\\database.sqlite",\n    "keys": "DB_DATABASE"\n  },\n  "error": {\n    "code": "database_unreachable",\n    "message": "Could not open the SQLite database C:\\\\projects\\\\acme\\\\database\\\\no-such-folder\\\\database.sqlite: unable to open database file",\n    "hint": "Check DB_DATABASE in .env: its folder must exist, and the file must be a SQLite database this user may read and write (a missing file in an existing folder is created). Then run the command again."\n  },\n  "warnings": []\n}\n',
}

export const SQLITE_UNOPENABLE_MIGRATE_058: CapturedRun = {
  command: 'node strut migrate --seed',
  code: 5,
  output:
    'Database: sqlite:C:\\projects\\acme\\database\\no-such-folder\\database.sqlite\nerror Could not open the SQLite database C:\\projects\\acme\\database\\no-such-folder\\database.sqlite: unable to open database file\nhint: Check DB_DATABASE in .env: its folder must exist, and the file must be a SQLite database this user may read and write (a missing file in an existing folder is created). Then run the command again.\n',
}

export const MYSQL_HOST_NOT_FOUND_MIGRATE_058: CapturedRun = {
  command: 'node strut migrate --seed',
  code: 5,
  output:
    'Database: mysql://root@db:43306/acme (TLS: require)\nerror Could not reach the MySQL server at db:43306: getaddrinfo ENOTFOUND db\nhint: Start the database server, or point DB_HOST / DB_PORT in .env at the one that runs, then run the command again.\n',
}

// Captured 2026-12-27 against throw-away mysql:8.4 (8.4.13), mariadb:11.4 (11.4.14) and
// postgres:18-alpine (18.7) containers (removed afterwards), framework 0.5.8 + auth 0.5.6 from npm.

/** PostgreSQL, a wrong password (SQLSTATE 28P01), `--json`. */
export const PGSQL_WRONG_PASSWORD_STATUS_JSON_058: CapturedRun = {
  command: 'node strut migrate:status --json',
  code: 5,
  output:
    '{\n  "schemaVersion": 1,\n  "ok": false,\n  "command": "migrate:status",\n  "exitCode": 5,\n  "data": {\n    "code": "database_login_failed",\n    "engine": "pgsql",\n    "where": "127.0.0.1:49796",\n    "user": "app_user",\n    "keys": "DB_USERNAME / DB_PASSWORD"\n  },\n  "error": {\n    "code": "database_login_failed",\n    "message": "The PostgreSQL server at 127.0.0.1:49796 refused the login for user \\"app_user\\": 28P01 (driver message not shown)",\n    "hint": "Check the user name and password in DB_USERNAME / DB_PASSWORD in .env (the account must exist on the server and be allowed to sign in from this machine), then run the command again."\n  },\n  "warnings": []\n}\n',
}

/** PostgreSQL, a login pg_hba.conf rejects (SQLSTATE 28000; also "no pg_hba.conf entry"), human output, migrations signing in with their own login. */
export const PGSQL_NO_ROLE_MIGRATE_058: CapturedRun = {
  command: 'node strut migrate --seed',
  code: 5,
  output:
    'Database: pgsql://app_owner@127.0.0.1:49796/acme (TLS: prefer)\nerror The PostgreSQL server at 127.0.0.1:49796 refused the login for user "app_owner": 28000 (driver message not shown)\nhint: Check the user name and password in DB_MIGRATION_USERNAME / DB_MIGRATION_PASSWORD in .env (the account must exist on the server and be allowed to sign in from this machine), then run the command again.\n',
}

/** MySQL, a wrong password (errno 1045), `--json`, migrations signing in with their own login. */
export const MYSQL_WRONG_PASSWORD_STATUS_JSON_058: CapturedRun = {
  command: 'node strut migrate:status --json',
  code: 5,
  output:
    '{\n  "schemaVersion": 1,\n  "ok": false,\n  "command": "migrate:status",\n  "exitCode": 5,\n  "data": {\n    "code": "database_login_failed",\n    "engine": "mysql",\n    "where": "127.0.0.1:53519",\n    "user": "app_owner",\n    "keys": "DB_MIGRATION_USERNAME / DB_MIGRATION_PASSWORD"\n  },\n  "error": {\n    "code": "database_login_failed",\n    "message": "The MySQL server at 127.0.0.1:53519 refused the login for user \\"app_owner\\": ER_ACCESS_DENIED_ERROR (errno 1045) (driver message not shown)",\n    "hint": "Check the user name and password in DB_MIGRATION_USERNAME / DB_MIGRATION_PASSWORD in .env (the account must exist on the server and be allowed to sign in from this machine), then run the command again."\n  },\n  "warnings": []\n}\n',
}

/** MariaDB, root without a password where root signs in only over the server's socket (errno 1698), human output. */
export const MARIADB_NO_PASSWORD_LOGIN_MIGRATE_058: CapturedRun = {
  command: 'node strut migrate --seed',
  code: 5,
  output:
    'Database: mariadb://root@127.0.0.1:49793/acme (TLS: prefer)\nerror The MariaDB server at 127.0.0.1:49793 refused the login for user "root": ER_ACCESS_DENIED_NO_PASSWORD_ERROR (errno 1698) (driver message not shown)\nhint: Check the user name and password in DB_USERNAME / DB_PASSWORD in .env (the account must exist on the server and be allowed to sign in from this machine), then run the command again.\n',
}

/** MySQL, no rights on the database (errno 1044), `--json` with 0.5.8's `grants` / `grantsFor: runtime`. */
export const MYSQL_NO_RIGHTS_STATUS_JSON_058: CapturedRun = {
  command: 'node strut migrate:status --json',
  code: 5,
  output:
    '{\n  "schemaVersion": 1,\n  "ok": false,\n  "command": "migrate:status",\n  "exitCode": 5,\n  "data": {\n    "code": "database_permission_denied",\n    "message": "MySQL refused the role \\"app_user\\" on database \\"acme\\": Access denied for user \'app_user\'@\'%\' to database \'acme\'",\n    "hint": "Migrations need an account that owns the schema: set DB_MIGRATION_USERNAME / DB_MIGRATION_PASSWORD to a role that owns the database: node strut migrate, migrate:* and db:seed then run as that role, and DB_USERNAME stays the app\'s role, which owns nothing (see .env.example). Or, to let the app\'s own account migrate, run as an account that may grant (for example root): GRANT CREATE, ALTER, DROP, INDEX, REFERENCES, SELECT, INSERT, UPDATE, DELETE ON `acme`.* TO \'app_user\'@\'%\';",\n    "grants": [\n      "GRANT CREATE, ALTER, DROP, INDEX, REFERENCES, SELECT, INSERT, UPDATE, DELETE ON `acme`.* TO \'app_user\'@\'%\';"\n    ],\n    "grantsFor": "runtime"\n  },\n  "error": {\n    "code": "database_permission_denied",\n    "message": "MySQL refused the role \\"app_user\\" on database \\"acme\\": Access denied for user \'app_user\'@\'%\' to database \'acme\'\\n  → Migrations need an account that owns the schema: set DB_MIGRATION_USERNAME / DB_MIGRATION_PASSWORD to a role that owns the database: node strut migrate, migrate:* and db:seed then run as that role, and DB_USERNAME stays the app\'s role, which owns nothing (see .env.example). Or, to let the app\'s own account migrate, run as an account that may grant (for example root): GRANT CREATE, ALTER, DROP, INDEX, REFERENCES, SELECT, INSERT, UPDATE, DELETE ON `acme`.* TO \'app_user\'@\'%\';"\n  },\n  "warnings": []\n}\n',
}

/** PostgreSQL, the migration role without CREATE on schema public, `--json`, `grantsFor: migration`. */
export const PGSQL_MIGRATION_ROLE_NO_CREATE_JSON_058: CapturedRun = {
  command: 'node strut migrate --seed --json',
  code: 5,
  output:
    '{\n  "schemaVersion": 1,\n  "ok": false,\n  "command": "migrate",\n  "exitCode": 5,\n  "data": {\n    "code": "database_permission_denied",\n    "message": "PostgreSQL refused the migration role \\"app_owner\\" on database \\"acme\\": permission denied for schema public",\n    "hint": "Run as a superuser or the database owner (psql): GRANT USAGE, CREATE ON SCHEMA \\"public\\" TO \\"app_owner\\"; Then run the command again, or set DB_MIGRATION_USERNAME to a role that already owns the database.",\n    "grants": [\n      "GRANT USAGE, CREATE ON SCHEMA \\"public\\" TO \\"app_owner\\";"\n    ],\n    "grantsFor": "migration"\n  },\n  "error": {\n    "code": "database_permission_denied",\n    "message": "PostgreSQL refused the migration role \\"app_owner\\" on database \\"acme\\": permission denied for schema public\\n  → Run as a superuser or the database owner (psql): GRANT USAGE, CREATE ON SCHEMA \\"public\\" TO \\"app_owner\\"; Then run the command again, or set DB_MIGRATION_USERNAME to a role that already owns the database."\n  },\n  "warnings": []\n}\n',
}
