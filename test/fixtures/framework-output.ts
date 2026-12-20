/**
 * Real output of `@strutvane/framework` 0.5.6 (with @strutvane/auth 0.5.3), captured 2026-12-20 from
 * an app this installer generated (`--db postgres --no-docker`) against a throw-away PostgreSQL 17
 * container, one run per cause: the server down (a port nothing listens on), a wrong password, a
 * migration the replay refuses (`SchemaError`), a migration the database refuses, an invalid
 * `.env`, and a role without CONNECT / without CREATE on schema public. stdout then stderr, as
 * the CLI wrote them; `NO_COLOR=1`. Nothing secret is in them (passwords were never printed).
 *
 * Each entry: the command, its exit code and its output. `test/command-failure.test.ts` reads
 * them; re-capture them when the framework's CLI output changes.
 */

/** One captured run. */
export interface CapturedRun {
  readonly command: string
  readonly code: number
  readonly output: string
}

export const UNREACHABLE_STATUS_JSON: CapturedRun = {
  command: 'node strut migrate:status --json',
  code: 1,
  output:
    '{\n  "schemaVersion": 1,\n  "ok": false,\n  "command": "migrate:status",\n  "exitCode": 1,\n  "data": null,\n  "error": {\n    "code": "internal_error",\n    "message": "Unexpected error: connect ECONNREFUSED 127.0.0.1:48156",\n    "hint": "Run again with --verbose for the stack trace, and report the bug."\n  },\n  "warnings": []\n}\n',
}

export const UNREACHABLE_MIGRATE: CapturedRun = {
  command: 'node strut migrate --seed',
  code: 1,
  output:
    'Database: pgsql://postgres@127.0.0.1:48156/acme (TLS: prefer)\nerror Unexpected error: connect ECONNREFUSED 127.0.0.1:48156\nhint: Run again with --verbose for the stack trace, and report the bug.\n',
}

export const WRONG_PASSWORD_STATUS_JSON: CapturedRun = {
  command: 'node strut migrate:status --json',
  code: 1,
  output:
    '{\n  "schemaVersion": 1,\n  "ok": false,\n  "command": "migrate:status",\n  "exitCode": 1,\n  "data": null,\n  "error": {\n    "code": "internal_error",\n    "message": "Unexpected error: password authentication failed for user \\"postgres\\"",\n    "hint": "Run again with --verbose for the stack trace, and report the bug."\n  },\n  "warnings": []\n}\n',
}

export const WRONG_PASSWORD_MIGRATE: CapturedRun = {
  command: 'node strut migrate --seed',
  code: 1,
  output:
    'Database: pgsql://postgres@127.0.0.1:48155/acme (TLS: prefer)\nerror Unexpected error: password authentication failed for user "postgres"\nhint: Run again with --verbose for the stack trace, and report the bug.\n',
}

export const REPLAY_FAILED_STATUS_JSON: CapturedRun = {
  command: 'node strut migrate:status --json',
  code: 3,
  output:
    '{\n  "schemaVersion": 1,\n  "ok": false,\n  "command": "migrate:status",\n  "exitCode": 3,\n  "data": {\n    "code": "replay_failed",\n    "message": "2026_12_21_000001_create_cache_again_table.ts failed: The table \\"cache\\" already exists: 2026_12_20_145624_create_cache_tables.ts creates it.",\n    "hint": "If 2026_12_21_000001_create_cache_again_table.ts is a second copy of that migration (for example an empty one written by make:model), delete it. To change the table, use schema.table(\'cache\', …) in a new migration."\n  },\n  "error": {\n    "code": "replay_failed",\n    "message": "2026_12_21_000001_create_cache_again_table.ts: 2026_12_21_000001_create_cache_again_table.ts failed: The table \\"cache\\" already exists: 2026_12_20_145624_create_cache_tables.ts creates it.\\n  → If 2026_12_21_000001_create_cache_again_table.ts is a second copy of that migration (for example an empty one written by make:model), delete it. To change the table, use schema.table(\'cache\', …) in a new migration."\n  },\n  "warnings": []\n}\n',
}

export const REPLAY_FAILED_MIGRATE: CapturedRun = {
  command: 'node strut migrate --seed',
  code: 3,
  output:
    'error 2026_12_21_000001_create_cache_again_table.ts: 2026_12_21_000001_create_cache_again_table.ts failed: The table "cache" already exists: 2026_12_20_145624_create_cache_tables.ts creates it.\n  → If 2026_12_21_000001_create_cache_again_table.ts is a second copy of that migration (for example an empty one written by make:model), delete it. To change the table, use schema.table(\'cache\', …) in a new migration.\n',
}

export const MIGRATION_FAILED_MIGRATE: CapturedRun = {
  command: 'node strut migrate --seed',
  code: 1,
  output:
    'Database: pgsql://postgres@127.0.0.1:48155/acme (TLS: prefer)\nerror 2026_12_21_000002_create_ghosts_table: 2026_12_21_000002_create_ghosts_table failed at statement 1 of 1: relation "ghosts" already exists\n  → Nothing from this migration was applied (it ran in one transaction). Fix the migration or the data, then run node strut migrate again.\n',
}

export const MIGRATION_FAILED_MIGRATE_JSON: CapturedRun = {
  command: 'node strut migrate --seed --json',
  code: 1,
  output:
    '{\n  "schemaVersion": 1,\n  "ok": false,\n  "command": "migrate",\n  "exitCode": 1,\n  "data": {\n    "code": "migration_failed",\n    "message": "2026_12_21_000002_create_ghosts_table failed at statement 1 of 1: relation \\"ghosts\\" already exists",\n    "hint": "Nothing from this migration was applied (it ran in one transaction). Fix the migration or the data, then run node strut migrate again."\n  },\n  "error": {\n    "code": "migration_failed",\n    "message": "2026_12_21_000002_create_ghosts_table: 2026_12_21_000002_create_ghosts_table failed at statement 1 of 1: relation \\"ghosts\\" already exists\\n  → Nothing from this migration was applied (it ran in one transaction). Fix the migration or the data, then run node strut migrate again."\n  },\n  "warnings": []\n}\n',
}

export const ENV_INVALID_STATUS_JSON: CapturedRun = {
  command: 'node strut migrate:status --json',
  code: 3,
  output:
    '{\n  "schemaVersion": 1,\n  "ok": false,\n  "command": "migrate:status",\n  "exitCode": 3,\n  "data": null,\n  "error": {\n    "code": "env_invalid",\n    "message": "Invalid environment: 1 problem.",\n    "hint": "Fix: set these keys in your .env file (see .env.example for every key and its meaning), then run the command again. `node strut env:check` compares the two.",\n    "issues": [\n      {\n        "path": [\n          "DB_CONNECTION"\n        ],\n        "message": "must be mysql, mariadb, pgsql (or postgres) or sqlite, not \\"oracle\\""\n      }\n    ]\n  },\n  "warnings": []\n}\n',
}

export const ENV_INVALID_MIGRATE: CapturedRun = {
  command: 'node strut migrate --seed',
  code: 3,
  output:
    'error Invalid environment: 1 problem.\n  - DB_CONNECTION: must be mysql, mariadb, pgsql (or postgres) or sqlite, not "oracle"\nhint: Fix: set these keys in your .env file (see .env.example for every key and its meaning), then run the command again. `node strut env:check` compares the two.\n',
}

export const NO_CONNECT_STATUS_JSON: CapturedRun = {
  command: 'node strut migrate:status --json',
  code: 5,
  output:
    '{\n  "schemaVersion": 1,\n  "ok": false,\n  "command": "migrate:status",\n  "exitCode": 5,\n  "data": {\n    "code": "database_permission_denied",\n    "message": "PostgreSQL refused the role \\"c2app_user\\" on database \\"acme\\": permission denied for database \\"acme\\"",\n    "hint": "Migrations need a role that owns the database: set DB_MIGRATION_USERNAME / DB_MIGRATION_PASSWORD to a role that owns the database: node strut migrate, migrate:* and db:seed then run as that role, and DB_USERNAME stays the app\'s role, which owns nothing (see .env.example). If the app\'s role can\'t connect at all, also run as a superuser or the database owner (psql): GRANT CONNECT ON DATABASE \\"acme\\" TO \\"c2app_user\\";"\n  },\n  "error": {\n    "code": "database_permission_denied",\n    "message": "PostgreSQL refused the role \\"c2app_user\\" on database \\"acme\\": permission denied for database \\"acme\\"\\n  → Migrations need a role that owns the database: set DB_MIGRATION_USERNAME / DB_MIGRATION_PASSWORD to a role that owns the database: node strut migrate, migrate:* and db:seed then run as that role, and DB_USERNAME stays the app\'s role, which owns nothing (see .env.example). If the app\'s role can\'t connect at all, also run as a superuser or the database owner (psql): GRANT CONNECT ON DATABASE \\"acme\\" TO \\"c2app_user\\";"\n  },\n  "warnings": []\n}\n',
}

export const NO_CONNECT_MIGRATE: CapturedRun = {
  command: 'node strut migrate --seed',
  code: 5,
  output:
    'Database: pgsql://c2app_user@127.0.0.1:48155/acme (TLS: prefer)\nerror PostgreSQL refused the role "c2app_user" on database "acme": permission denied for database "acme"\n  → Migrations need a role that owns the database: set DB_MIGRATION_USERNAME / DB_MIGRATION_PASSWORD to a role that owns the database: node strut migrate, migrate:* and db:seed then run as that role, and DB_USERNAME stays the app\'s role, which owns nothing (see .env.example). If the app\'s role can\'t connect at all, also run as a superuser or the database owner (psql): GRANT CONNECT ON DATABASE "acme" TO "c2app_user";\n',
}

export const NO_CREATE_MIGRATE: CapturedRun = {
  command: 'node strut migrate --seed',
  code: 5,
  output:
    'Database: pgsql://c2app_user@127.0.0.1:48155/acme (TLS: prefer)\nerror PostgreSQL refused the role "c2app_user" on database "acme": permission denied for schema public\n  → Migrations need a role that owns the database: set DB_MIGRATION_USERNAME / DB_MIGRATION_PASSWORD to a role that owns the database: node strut migrate, migrate:* and db:seed then run as that role, and DB_USERNAME stays the app\'s role, which owns nothing (see .env.example).\n',
}
