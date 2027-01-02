/**
 * The `.env` keys that code outside the app template reads, copied from its source so the tests
 * can prove the generated `.env` and `.env.example` list every one of them (CONSISTENCY #132).
 * The vendored skeleton's own `config/*.ts` files are scanned by the tests; these are the keys
 * they do NOT read. strutvane-skeleton `test/framework-env-keys.ts` holds the same lists.
 *
 * Why a copied list: the installer never depends on the framework (decision B8). Refresh it when
 * the framework or `@strutvane/redis` adds or removes a key; each list says where and when it was
 * read.
 *
 * @module
 */

/**
 * The default connection, read by `@strutvane/framework` itself (`src/database/config.ts`
 * `databaseSettings` / `migrationSettings`, `src/foundation/database.ts`,
 * `src/runtime/schema-commands.ts`). Source: framework branch `v2/env-connections` (worktree
 * fw-env, 46f7def + the uncommitted #132 work), NEXT.md "Keys the skeleton .env.example and
 * installer env.ts must list", read 2026-11-27.
 */
export const DEFAULT_CONNECTION_KEYS: readonly string[] = [
  'DB_CONNECTION',
  'DB_URL',
  'DB_HOST',
  'DB_PORT',
  'DB_DATABASE',
  'DB_TEST_DATABASE',
  'DB_USERNAME',
  'DB_PASSWORD',
  'DB_SOCKET',
  'DB_SSLMODE',
  'DB_SSL_CA',
  'DB_MIGRATION_URL',
  'DB_MIGRATION_USERNAME',
  'DB_MIGRATION_PASSWORD',
  'DB_MIGRATION_LOCK_TIMEOUT',
  'DB_MIGRATION_REPLAY_TIMEOUT',
  'DB_UNSAFE_NO_TLS',
  'DB_UNSAFE_PRIVILEGED_ROLE',
  // Framework 0.5.9+ (framework#70): MySQL 8 sign-in without TLS. Read from the published 0.8.0
  // (gitHead 265504c) `src/database/mysql-public-key.ts` on 2027-01-02.
  'DB_SERVER_PUBLIC_KEY',
  'DB_ALLOW_PUBLIC_KEY_RETRIEVAL',
]

/**
 * What each extra connection reads as `DB_<NAME>_<SUFFIX>` (same source:
 * `src/foundation/database-connections.ts` `DECLARATION_KEYS` / `SECRET_KEYS`, and
 * `src/database/config.ts`).
 */
export const CONNECTION_SUFFIXES: readonly string[] = [
  'DRIVER',
  'URL',
  'HOST',
  'PORT',
  'DATABASE',
  'TEST_DATABASE',
  'USERNAME',
  'PASSWORD',
  'SOCKET',
  'SSLMODE',
  'SSL_CA',
  'MIGRATION_URL',
  'MIGRATION_USERNAME',
  'MIGRATION_PASSWORD',
  'UNSAFE_NO_TLS',
  'UNSAFE_PRIVILEGED_ROLE',
  'SERVER_PUBLIC_KEY',
  'ALLOW_PUBLIC_KEY_RETRIEVAL',
]

/**
 * Read straight from the environment by the framework (outside the database), besides the keys
 * the template's config files read. `TRUST_PROXY`: `src/runtime/boot-validation.ts` refuses an
 * EMPTY value, so `.env.example` must hold a number. Same source and date as above.
 */
export const FRAMEWORK_DIRECT_KEYS: readonly string[] = [
  'APP_ENV',
  'APP_KEY',
  'APP_PREVIOUS_KEYS',
  'APP_URL',
  'APP_DEBUG',
  'TRUST_PROXY',
]

/**
 * Optional keys the framework reads straight from the environment that the env files only
 * document, commented out (`# KEY=value`): setting them changes behaviour a new app should not get
 * by default. `APP_REQUIRE_HTTPS`: framework 0.5.7 `src/runtime/server.ts` and
 * `src/security/boot-guards.ts` (`requiresHttps`; unset, empty or false/0/no/off is off), read
 * 2026-12-20 at 6e21c65, the published 0.5.7's gitHead. 0.6 makes the refusal the default.
 */
export const FRAMEWORK_DOCUMENTED_KEYS: readonly string[] = ['APP_REQUIRE_HTTPS']

/**
 * Read by the framework but never written to `.env` on purpose: process settings, and
 * `STRUT_ENV_KEY`, the key of `node strut env:encrypt` / `env:decrypt`, which must never sit in
 * a file next to what it protects.
 */
export const NOT_ENV_FILE_KEYS: readonly string[] = [
  'NODE_ENV',
  'NO_COLOR',
  'FORCE_COLOR',
  'STRUT_ENV_KEY',
]

/**
 * `@strutvane/redis` (decision #132: always listed; the package is needed to use them). Source:
 * redis `origin/main` 805ede1 (0.2.0-next.1), README "Configuration" and `src/config.ts`, read
 * 2026-11-27. `REDIS_PREFIX` is two parts, `<app>:<environment>:` (decision #135).
 */
export const REDIS_KEYS: readonly string[] = [
  'REDIS_URL',
  'REDIS_HOST',
  'REDIS_PORT',
  'REDIS_USERNAME',
  'REDIS_PASSWORD',
  'REDIS_DB',
  'REDIS_TLS',
  'REDIS_TLS_CA',
  'REDIS_TLS_SERVERNAME',
  'REDIS_ALLOW_NO_PASSWORD',
  'REDIS_PREFIX',
  'REDIS_CONNECT_TIMEOUT',
  'REDIS_COMMAND_TIMEOUT',
]
