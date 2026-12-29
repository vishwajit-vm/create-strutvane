/**
 * Real output of `@strutvane/framework` 0.5.7 (with @strutvane/auth 0.5.6) on MySQL 8.4.13 and
 * MariaDB 11.8.10, captured 2026-12-23 from an app this installer generated (`--db mysql --no-docker`)
 * against two throw-away containers (`mysql:8.4`, `mariadb:11`), one run per cause, with
 * `DB_CONNECTION` set to `mysql` or `mariadb`:
 *
 * - the server down (a port nothing listens on);
 * - a wrong password;
 * - an account with no rights on the database (MySQL errno 1044 at connect);
 * - an account with SELECT only (errno 1142: CREATE denied on the `migrations` table);
 * - a migration the server refuses (its table already exists, errno 1050): the first run says
 *   `migration_failed`; a second run of the same migration says `migration_interrupted`, because
 *   MySQL and MariaDB commit each schema change on their own and the framework cannot tell
 *   whether the statement took effect;
 * - a host name that does not resolve (`getaddrinfo ENOTFOUND`): what the driver says inside the
 *   app container when Docker's DNS no longer knows the `db` service. Captured on the host with
 *   an unresolvable name, then renamed to `db`; not captured inside a container.
 *
 * stdout then stderr, as the CLI wrote them; `NO_COLOR=1`. Redacted: the client address Docker
 * gave the server (now 192.0.2.10, a documentation address) and the two limited accounts (now
 * `app_user`, `app_reader`). `root`, `acme` and the ports are the fixture's own throw-away values.
 * No password was ever printed.
 *
 * `test/command-failure-mysql.test.ts` reads them; re-capture them when the framework's CLI
 * output changes.
 */
import type { CapturedRun } from './framework-output.ts'

export const MYSQL_UNREACHABLE_STATUS_JSON: CapturedRun = {
  command: 'node strut migrate:status --json',
  code: 1,
  output:
    '{\n  "schemaVersion": 1,\n  "ok": false,\n  "command": "migrate:status",\n  "exitCode": 1,\n  "data": null,\n  "error": {\n    "code": "internal_error",\n    "message": "Unexpected error: connect ECONNREFUSED 127.0.0.1:43399",\n    "hint": "Run again with --verbose for the stack trace, and report the bug."\n  },\n  "warnings": []\n}\n',
}

export const MYSQL_UNREACHABLE_MIGRATE: CapturedRun = {
  command: 'node strut migrate --seed',
  code: 1,
  output:
    'Database: mysql://root@127.0.0.1:43399/acme (TLS: prefer)\nerror Unexpected error: connect ECONNREFUSED 127.0.0.1:43399\nhint: Run again with --verbose for the stack trace, and report the bug.\n',
}

export const MYSQL_WRONG_PASSWORD_STATUS_JSON: CapturedRun = {
  command: 'node strut migrate:status --json',
  code: 1,
  output:
    '{\n  "schemaVersion": 1,\n  "ok": false,\n  "command": "migrate:status",\n  "exitCode": 1,\n  "data": null,\n  "error": {\n    "code": "internal_error",\n    "message": "Unexpected error: Access denied for user \'root\'@\'192.0.2.10\' (using password: YES)",\n    "hint": "Run again with --verbose for the stack trace, and report the bug."\n  },\n  "warnings": []\n}\n',
}

export const MYSQL_WRONG_PASSWORD_MIGRATE: CapturedRun = {
  command: 'node strut migrate --seed',
  code: 1,
  output:
    "Database: mysql://root@127.0.0.1:43306/acme (TLS: prefer)\nerror Unexpected error: Access denied for user 'root'@'192.0.2.10' (using password: YES)\nhint: Run again with --verbose for the stack trace, and report the bug.\n",
}

export const MYSQL_NO_DATABASE_RIGHTS_STATUS_JSON: CapturedRun = {
  command: 'node strut migrate:status --json',
  code: 5,
  output:
    '{\n  "schemaVersion": 1,\n  "ok": false,\n  "command": "migrate:status",\n  "exitCode": 5,\n  "data": {\n    "code": "database_permission_denied",\n    "message": "MySQL refused the role \\"app_user\\" on database \\"acme\\": Access denied for user \'app_user\'@\'%\' to database \'acme\'",\n    "hint": "Migrations need an account that owns the schema: set DB_MIGRATION_USERNAME / DB_MIGRATION_PASSWORD to a role that owns the database: node strut migrate, migrate:* and db:seed then run as that role, and DB_USERNAME stays the app\'s role, which owns nothing (see .env.example). Or, to let the app\'s own account migrate, run as an account that may grant (for example root): GRANT CREATE, ALTER, DROP, INDEX, REFERENCES, SELECT, INSERT, UPDATE, DELETE ON `acme`.* TO \'app_user\'@\'%\';"\n  },\n  "error": {\n    "code": "database_permission_denied",\n    "message": "MySQL refused the role \\"app_user\\" on database \\"acme\\": Access denied for user \'app_user\'@\'%\' to database \'acme\'\\n  → Migrations need an account that owns the schema: set DB_MIGRATION_USERNAME / DB_MIGRATION_PASSWORD to a role that owns the database: node strut migrate, migrate:* and db:seed then run as that role, and DB_USERNAME stays the app\'s role, which owns nothing (see .env.example). Or, to let the app\'s own account migrate, run as an account that may grant (for example root): GRANT CREATE, ALTER, DROP, INDEX, REFERENCES, SELECT, INSERT, UPDATE, DELETE ON `acme`.* TO \'app_user\'@\'%\';"\n  },\n  "warnings": []\n}\n',
}

export const MYSQL_NO_DATABASE_RIGHTS_MIGRATE: CapturedRun = {
  command: 'node strut migrate --seed',
  code: 5,
  output:
    "Database: mysql://app_user@127.0.0.1:43306/acme (TLS: prefer)\nerror MySQL refused the role \"app_user\" on database \"acme\": Access denied for user 'app_user'@'%' to database 'acme'\n  → Migrations need an account that owns the schema: set DB_MIGRATION_USERNAME / DB_MIGRATION_PASSWORD to a role that owns the database: node strut migrate, migrate:* and db:seed then run as that role, and DB_USERNAME stays the app's role, which owns nothing (see .env.example). Or, to let the app's own account migrate, run as an account that may grant (for example root): GRANT CREATE, ALTER, DROP, INDEX, REFERENCES, SELECT, INSERT, UPDATE, DELETE ON `acme`.* TO 'app_user'@'%';\n",
}

export const MYSQL_NO_CREATE_MIGRATE: CapturedRun = {
  command: 'node strut migrate --seed',
  code: 5,
  output:
    "Database: mysql://app_reader@127.0.0.1:43306/acme (TLS: prefer)\nerror MySQL refused the role \"app_reader\" on database \"acme\": CREATE command denied to user 'app_reader'@'192.0.2.10' for table 'migrations'\n  → Migrations need an account that owns the schema: set DB_MIGRATION_USERNAME / DB_MIGRATION_PASSWORD to a role that owns the database: node strut migrate, migrate:* and db:seed then run as that role, and DB_USERNAME stays the app's role, which owns nothing (see .env.example). Or, to let the app's own account migrate, run as an account that may grant (for example root): GRANT CREATE, ALTER, DROP, INDEX, REFERENCES, SELECT, INSERT, UPDATE, DELETE ON `acme`.* TO 'app_reader'@'192.0.2.10';\n",
}

export const MYSQL_NO_CREATE_MIGRATE_JSON: CapturedRun = {
  command: 'node strut migrate --seed --json',
  code: 5,
  output:
    '{\n  "schemaVersion": 1,\n  "ok": false,\n  "command": "migrate",\n  "exitCode": 5,\n  "data": {\n    "code": "database_permission_denied",\n    "message": "MySQL refused the role \\"app_reader\\" on database \\"acme\\": CREATE command denied to user \'app_reader\'@\'192.0.2.10\' for table \'migrations\'",\n    "hint": "Migrations need an account that owns the schema: set DB_MIGRATION_USERNAME / DB_MIGRATION_PASSWORD to a role that owns the database: node strut migrate, migrate:* and db:seed then run as that role, and DB_USERNAME stays the app\'s role, which owns nothing (see .env.example). Or, to let the app\'s own account migrate, run as an account that may grant (for example root): GRANT CREATE, ALTER, DROP, INDEX, REFERENCES, SELECT, INSERT, UPDATE, DELETE ON `acme`.* TO \'app_reader\'@\'192.0.2.10\';"\n  },\n  "error": {\n    "code": "database_permission_denied",\n    "message": "MySQL refused the role \\"app_reader\\" on database \\"acme\\": CREATE command denied to user \'app_reader\'@\'192.0.2.10\' for table \'migrations\'\\n  → Migrations need an account that owns the schema: set DB_MIGRATION_USERNAME / DB_MIGRATION_PASSWORD to a role that owns the database: node strut migrate, migrate:* and db:seed then run as that role, and DB_USERNAME stays the app\'s role, which owns nothing (see .env.example). Or, to let the app\'s own account migrate, run as an account that may grant (for example root): GRANT CREATE, ALTER, DROP, INDEX, REFERENCES, SELECT, INSERT, UPDATE, DELETE ON `acme`.* TO \'app_reader\'@\'192.0.2.10\';"\n  },\n  "warnings": []\n}\n',
}

export const MYSQL_MIGRATION_FAILED_MIGRATE: CapturedRun = {
  command: 'node strut migrate --seed',
  code: 1,
  output:
    "Database: mysql://root@127.0.0.1:43306/acme (TLS: prefer)\nerror 2026_12_23_000001_create_ghosts_table: 2026_12_23_000001_create_ghosts_table failed at statement 1 of 1: Table 'ghosts' already exists. 0 statement(s) before it are applied (MySQL and MariaDB commit each schema change on its own).\n  → Fix the cause (usually the data), then run node strut migrate again: it resumes at the failed statement. If the object it creates already exists: when an interrupted earlier run made it exactly as the statement says, record the statement instead (UPDATE `migrations` SET `progress` = 1 WHERE `migration` = '2026_12_23_000001_create_ghosts_table'); when it was made some other way, drop or rename it, because the migration must not adopt it. To abandon the migration, undo the applied statements by hand and delete its row from the migrations table.\n",
}

export const MYSQL_MIGRATION_FAILED_MIGRATE_JSON: CapturedRun = {
  command: 'node strut migrate --seed --json',
  code: 1,
  output:
    '{\n  "schemaVersion": 1,\n  "ok": false,\n  "command": "migrate",\n  "exitCode": 1,\n  "data": {\n    "code": "migration_failed",\n    "message": "2026_12_23_000001_create_ghosts_table failed at statement 1 of 1: Table \'ghosts\' already exists. 0 statement(s) before it are applied (MySQL and MariaDB commit each schema change on its own).",\n    "hint": "Fix the cause (usually the data), then run node strut migrate again: it resumes at the failed statement. If the object it creates already exists: when an interrupted earlier run made it exactly as the statement says, record the statement instead (UPDATE `migrations` SET `progress` = 1 WHERE `migration` = \'2026_12_23_000001_create_ghosts_table\'); when it was made some other way, drop or rename it, because the migration must not adopt it. To abandon the migration, undo the applied statements by hand and delete its row from the migrations table."\n  },\n  "error": {\n    "code": "migration_failed",\n    "message": "2026_12_23_000001_create_ghosts_table: 2026_12_23_000001_create_ghosts_table failed at statement 1 of 1: Table \'ghosts\' already exists. 0 statement(s) before it are applied (MySQL and MariaDB commit each schema change on its own).\\n  → Fix the cause (usually the data), then run node strut migrate again: it resumes at the failed statement. If the object it creates already exists: when an interrupted earlier run made it exactly as the statement says, record the statement instead (UPDATE `migrations` SET `progress` = 1 WHERE `migration` = \'2026_12_23_000001_create_ghosts_table\'); when it was made some other way, drop or rename it, because the migration must not adopt it. To abandon the migration, undo the applied statements by hand and delete its row from the migrations table."\n  },\n  "warnings": []\n}\n',
}

export const MYSQL_MIGRATION_INTERRUPTED_MIGRATE_JSON: CapturedRun = {
  command: 'node strut migrate --seed --json',
  code: 1,
  output:
    '{\n  "schemaVersion": 1,\n  "ok": false,\n  "command": "migrate",\n  "exitCode": 1,\n  "data": {\n    "code": "migration_interrupted",\n    "message": "2026_12_23_000001_create_ghosts_table was interrupted while migrating: statement 1 of 1 may or may not have taken effect, and the database doesn\'t clearly show which.\\n  CREATE TABLE `ghosts` (\\n  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,\\n  `name` VARCHAR(255) NOT NULL\\n)",\n    "hint": "Check whether the table ghosts exists and, if it does, whether it is exactly the table the statement creates, and make the database match either the state before the statement or after it. Then, if it took effect, record it: UPDATE `migrations` SET `progress` = 1 WHERE `migration` = \'2026_12_23_000001_create_ghosts_table\'; and run the command again."\n  },\n  "error": {\n    "code": "migration_interrupted",\n    "message": "2026_12_23_000001_create_ghosts_table: 2026_12_23_000001_create_ghosts_table was interrupted while migrating: statement 1 of 1 may or may not have taken effect, and the database doesn\'t clearly show which.\\n  CREATE TABLE `ghosts` (\\n  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,\\n  `name` VARCHAR(255) NOT NULL\\n)\\n  → Check whether the table ghosts exists and, if it does, whether it is exactly the table the statement creates, and make the database match either the state before the statement or after it. Then, if it took effect, record it: UPDATE `migrations` SET `progress` = 1 WHERE `migration` = \'2026_12_23_000001_create_ghosts_table\'; and run the command again."\n  },\n  "warnings": [\n    "Resuming 2026_12_23_000001_create_ghosts_table after statement 0 (MySQL applies schema changes one statement at a time)"\n  ]\n}\n',
}

export const MYSQL_HOST_NOT_FOUND_MIGRATE: CapturedRun = {
  command: 'node strut migrate --seed',
  code: 1,
  output:
    'Database: mysql://root@db:43306/acme (TLS: require)\nerror Unexpected error: getaddrinfo ENOTFOUND db\nhint: Run again with --verbose for the stack trace, and report the bug.\n',
}

export const MARIADB_UNREACHABLE_STATUS_JSON: CapturedRun = {
  command: 'node strut migrate:status --json',
  code: 1,
  output:
    '{\n  "schemaVersion": 1,\n  "ok": false,\n  "command": "migrate:status",\n  "exitCode": 1,\n  "data": null,\n  "error": {\n    "code": "internal_error",\n    "message": "Unexpected error: connect ECONNREFUSED 127.0.0.1:43399",\n    "hint": "Run again with --verbose for the stack trace, and report the bug."\n  },\n  "warnings": []\n}\n',
}

export const MARIADB_UNREACHABLE_MIGRATE: CapturedRun = {
  command: 'node strut migrate --seed',
  code: 1,
  output:
    'Database: mariadb://root@127.0.0.1:43399/acme (TLS: prefer)\nerror Unexpected error: connect ECONNREFUSED 127.0.0.1:43399\nhint: Run again with --verbose for the stack trace, and report the bug.\n',
}

export const MARIADB_WRONG_PASSWORD_STATUS_JSON: CapturedRun = {
  command: 'node strut migrate:status --json',
  code: 1,
  output:
    '{\n  "schemaVersion": 1,\n  "ok": false,\n  "command": "migrate:status",\n  "exitCode": 1,\n  "data": null,\n  "error": {\n    "code": "internal_error",\n    "message": "Unexpected error: Access denied for user \'root\'@\'192.0.2.10\' (using password: YES)",\n    "hint": "Run again with --verbose for the stack trace, and report the bug."\n  },\n  "warnings": []\n}\n',
}

export const MARIADB_WRONG_PASSWORD_MIGRATE: CapturedRun = {
  command: 'node strut migrate --seed',
  code: 1,
  output:
    "Database: mariadb://root@127.0.0.1:43307/acme (TLS: prefer)\nerror Unexpected error: Access denied for user 'root'@'192.0.2.10' (using password: YES)\nhint: Run again with --verbose for the stack trace, and report the bug.\n",
}

export const MARIADB_NO_DATABASE_RIGHTS_STATUS_JSON: CapturedRun = {
  command: 'node strut migrate:status --json',
  code: 5,
  output:
    '{\n  "schemaVersion": 1,\n  "ok": false,\n  "command": "migrate:status",\n  "exitCode": 5,\n  "data": {\n    "code": "database_permission_denied",\n    "message": "MariaDB refused the role \\"app_user\\" on database \\"acme\\": Access denied for user \'app_user\'@\'%\' to database \'acme\'",\n    "hint": "Migrations need an account that owns the schema: set DB_MIGRATION_USERNAME / DB_MIGRATION_PASSWORD to a role that owns the database: node strut migrate, migrate:* and db:seed then run as that role, and DB_USERNAME stays the app\'s role, which owns nothing (see .env.example). Or, to let the app\'s own account migrate, run as an account that may grant (for example root): GRANT CREATE, ALTER, DROP, INDEX, REFERENCES, SELECT, INSERT, UPDATE, DELETE ON `acme`.* TO \'app_user\'@\'%\';"\n  },\n  "error": {\n    "code": "database_permission_denied",\n    "message": "MariaDB refused the role \\"app_user\\" on database \\"acme\\": Access denied for user \'app_user\'@\'%\' to database \'acme\'\\n  → Migrations need an account that owns the schema: set DB_MIGRATION_USERNAME / DB_MIGRATION_PASSWORD to a role that owns the database: node strut migrate, migrate:* and db:seed then run as that role, and DB_USERNAME stays the app\'s role, which owns nothing (see .env.example). Or, to let the app\'s own account migrate, run as an account that may grant (for example root): GRANT CREATE, ALTER, DROP, INDEX, REFERENCES, SELECT, INSERT, UPDATE, DELETE ON `acme`.* TO \'app_user\'@\'%\';"\n  },\n  "warnings": []\n}\n',
}

export const MARIADB_NO_DATABASE_RIGHTS_MIGRATE: CapturedRun = {
  command: 'node strut migrate --seed',
  code: 5,
  output:
    "Database: mariadb://app_user@127.0.0.1:43307/acme (TLS: prefer)\nerror MariaDB refused the role \"app_user\" on database \"acme\": Access denied for user 'app_user'@'%' to database 'acme'\n  → Migrations need an account that owns the schema: set DB_MIGRATION_USERNAME / DB_MIGRATION_PASSWORD to a role that owns the database: node strut migrate, migrate:* and db:seed then run as that role, and DB_USERNAME stays the app's role, which owns nothing (see .env.example). Or, to let the app's own account migrate, run as an account that may grant (for example root): GRANT CREATE, ALTER, DROP, INDEX, REFERENCES, SELECT, INSERT, UPDATE, DELETE ON `acme`.* TO 'app_user'@'%';\n",
}

export const MARIADB_NO_CREATE_MIGRATE: CapturedRun = {
  command: 'node strut migrate --seed',
  code: 5,
  output:
    "Database: mariadb://app_reader@127.0.0.1:43307/acme (TLS: prefer)\nerror MariaDB refused the role \"app_reader\" on database \"acme\": CREATE command denied to user 'app_reader'@'192.0.2.10' for table `acme`.`migrations`\n  → Migrations need an account that owns the schema: set DB_MIGRATION_USERNAME / DB_MIGRATION_PASSWORD to a role that owns the database: node strut migrate, migrate:* and db:seed then run as that role, and DB_USERNAME stays the app's role, which owns nothing (see .env.example). Or, to let the app's own account migrate, run as an account that may grant (for example root): GRANT CREATE, ALTER, DROP, INDEX, REFERENCES, SELECT, INSERT, UPDATE, DELETE ON `acme`.* TO 'app_reader'@'192.0.2.10';\n",
}

export const MARIADB_NO_CREATE_MIGRATE_JSON: CapturedRun = {
  command: 'node strut migrate --seed --json',
  code: 5,
  output:
    '{\n  "schemaVersion": 1,\n  "ok": false,\n  "command": "migrate",\n  "exitCode": 5,\n  "data": {\n    "code": "database_permission_denied",\n    "message": "MariaDB refused the role \\"app_reader\\" on database \\"acme\\": CREATE command denied to user \'app_reader\'@\'192.0.2.10\' for table `acme`.`migrations`",\n    "hint": "Migrations need an account that owns the schema: set DB_MIGRATION_USERNAME / DB_MIGRATION_PASSWORD to a role that owns the database: node strut migrate, migrate:* and db:seed then run as that role, and DB_USERNAME stays the app\'s role, which owns nothing (see .env.example). Or, to let the app\'s own account migrate, run as an account that may grant (for example root): GRANT CREATE, ALTER, DROP, INDEX, REFERENCES, SELECT, INSERT, UPDATE, DELETE ON `acme`.* TO \'app_reader\'@\'192.0.2.10\';"\n  },\n  "error": {\n    "code": "database_permission_denied",\n    "message": "MariaDB refused the role \\"app_reader\\" on database \\"acme\\": CREATE command denied to user \'app_reader\'@\'192.0.2.10\' for table `acme`.`migrations`\\n  → Migrations need an account that owns the schema: set DB_MIGRATION_USERNAME / DB_MIGRATION_PASSWORD to a role that owns the database: node strut migrate, migrate:* and db:seed then run as that role, and DB_USERNAME stays the app\'s role, which owns nothing (see .env.example). Or, to let the app\'s own account migrate, run as an account that may grant (for example root): GRANT CREATE, ALTER, DROP, INDEX, REFERENCES, SELECT, INSERT, UPDATE, DELETE ON `acme`.* TO \'app_reader\'@\'192.0.2.10\';"\n  },\n  "warnings": []\n}\n',
}

export const MARIADB_MIGRATION_FAILED_MIGRATE: CapturedRun = {
  command: 'node strut migrate --seed',
  code: 1,
  output:
    "Database: mariadb://root@127.0.0.1:43307/acme (TLS: prefer)\nerror 2026_12_23_000001_create_ghosts_table: 2026_12_23_000001_create_ghosts_table failed at statement 1 of 1: Table 'ghosts' already exists. 0 statement(s) before it are applied (MySQL and MariaDB commit each schema change on its own).\n  → Fix the cause (usually the data), then run node strut migrate again: it resumes at the failed statement. If the object it creates already exists: when an interrupted earlier run made it exactly as the statement says, record the statement instead (UPDATE `migrations` SET `progress` = 1 WHERE `migration` = '2026_12_23_000001_create_ghosts_table'); when it was made some other way, drop or rename it, because the migration must not adopt it. To abandon the migration, undo the applied statements by hand and delete its row from the migrations table.\n",
}

export const MARIADB_MIGRATION_FAILED_MIGRATE_JSON: CapturedRun = {
  command: 'node strut migrate --seed --json',
  code: 1,
  output:
    '{\n  "schemaVersion": 1,\n  "ok": false,\n  "command": "migrate",\n  "exitCode": 1,\n  "data": {\n    "code": "migration_failed",\n    "message": "2026_12_23_000001_create_ghosts_table failed at statement 1 of 1: Table \'ghosts\' already exists. 0 statement(s) before it are applied (MySQL and MariaDB commit each schema change on its own).",\n    "hint": "Fix the cause (usually the data), then run node strut migrate again: it resumes at the failed statement. If the object it creates already exists: when an interrupted earlier run made it exactly as the statement says, record the statement instead (UPDATE `migrations` SET `progress` = 1 WHERE `migration` = \'2026_12_23_000001_create_ghosts_table\'); when it was made some other way, drop or rename it, because the migration must not adopt it. To abandon the migration, undo the applied statements by hand and delete its row from the migrations table."\n  },\n  "error": {\n    "code": "migration_failed",\n    "message": "2026_12_23_000001_create_ghosts_table: 2026_12_23_000001_create_ghosts_table failed at statement 1 of 1: Table \'ghosts\' already exists. 0 statement(s) before it are applied (MySQL and MariaDB commit each schema change on its own).\\n  → Fix the cause (usually the data), then run node strut migrate again: it resumes at the failed statement. If the object it creates already exists: when an interrupted earlier run made it exactly as the statement says, record the statement instead (UPDATE `migrations` SET `progress` = 1 WHERE `migration` = \'2026_12_23_000001_create_ghosts_table\'); when it was made some other way, drop or rename it, because the migration must not adopt it. To abandon the migration, undo the applied statements by hand and delete its row from the migrations table."\n  },\n  "warnings": []\n}\n',
}

export const MARIADB_MIGRATION_INTERRUPTED_MIGRATE_JSON: CapturedRun = {
  command: 'node strut migrate --seed --json',
  code: 1,
  output:
    '{\n  "schemaVersion": 1,\n  "ok": false,\n  "command": "migrate",\n  "exitCode": 1,\n  "data": {\n    "code": "migration_interrupted",\n    "message": "2026_12_23_000001_create_ghosts_table was interrupted while migrating: statement 1 of 1 may or may not have taken effect, and the database doesn\'t clearly show which.\\n  CREATE TABLE `ghosts` (\\n  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,\\n  `name` VARCHAR(255) NOT NULL\\n)",\n    "hint": "Check whether the table ghosts exists and, if it does, whether it is exactly the table the statement creates, and make the database match either the state before the statement or after it. Then, if it took effect, record it: UPDATE `migrations` SET `progress` = 1 WHERE `migration` = \'2026_12_23_000001_create_ghosts_table\'; and run the command again."\n  },\n  "error": {\n    "code": "migration_interrupted",\n    "message": "2026_12_23_000001_create_ghosts_table: 2026_12_23_000001_create_ghosts_table was interrupted while migrating: statement 1 of 1 may or may not have taken effect, and the database doesn\'t clearly show which.\\n  CREATE TABLE `ghosts` (\\n  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,\\n  `name` VARCHAR(255) NOT NULL\\n)\\n  → Check whether the table ghosts exists and, if it does, whether it is exactly the table the statement creates, and make the database match either the state before the statement or after it. Then, if it took effect, record it: UPDATE `migrations` SET `progress` = 1 WHERE `migration` = \'2026_12_23_000001_create_ghosts_table\'; and run the command again."\n  },\n  "warnings": [\n    "Resuming 2026_12_23_000001_create_ghosts_table after statement 0 (MySQL applies schema changes one statement at a time)"\n  ]\n}\n',
}

export const MARIADB_HOST_NOT_FOUND_MIGRATE: CapturedRun = {
  command: 'node strut migrate --seed',
  code: 1,
  output:
    'Database: mariadb://root@db:43307/acme (TLS: require)\nerror Unexpected error: getaddrinfo ENOTFOUND db\nhint: Run again with --verbose for the stack trace, and report the bug.\n',
}
