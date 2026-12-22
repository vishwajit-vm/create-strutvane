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
 * These need no database server. A refused login and a missing GRANT do: see
 * `framework-058-derived.ts` (derived, not captured). Redacted: the project folder (now
 * `C:\projects\acme`). stdout then stderr, as the CLI wrote them; `NO_COLOR=1`.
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
