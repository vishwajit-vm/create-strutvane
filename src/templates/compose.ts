/**
 * Docker mode: the git-ignored `docker/compose.yaml` that runs EVERYTHING in containers, like
 * Laravel Sail (ADR-0006: this local stack is git-ignored; a production Dockerfile or dev container
 * is a separate, committed opt-in under ADR-0021, see workflow-files.ts), plus the database's first-start
 * init script.
 *
 * Services:
 * - `app`: the official `node:24` image. The project folder is bind-mounted at `/app`;
 *   `node_modules` lives in a named volume (fast on Windows/macOS, and no native-module mix-up
 *   between the host OS and Linux). The container idles; `node strut <cmd>` on the host runs
 *   `docker compose exec app node strut <cmd>`, so `npm run dev` serves API + UI from the
 *   container on one port (HMR uses the same port). File watching polls, because change events
 *   do not cross Windows/macOS bind mounts reliably.
 * - `db`: MySQL 8.4 (default) or PostgreSQL 18; absent for SQLite (a file in the project).
 * - `mailpit`: catches every email the app sends; inbox at http://localhost:8025.
 * - `redis` / `meilisearch`: only when `@strutvane/redis` / `@strutvane/search` with the
 *   Meilisearch engine is picked
 *   (acceptance D-11: inside the app container 127.0.0.1 is the app itself, so those add-ons had
 *   nothing to talk to). Private to the compose network: no published port, so no password is
 *   needed on this machine; `.env` points the add-ons at them (`REDIS_HOST=redis`, ...).
 *
 * Rules (security review F-19/F-20, user brief):
 * - every published port is bound to 127.0.0.1;
 * - secrets come only from `.env` (the app reads `/app/.env` itself; `${VAR:?}` for the
 *   database); nothing is baked into an image, and no password is ever on a command line;
 * - no `env_file` on the app (acceptance D-06): compose would copy `.env` into the container's
 *   environment once, at creation, and the real environment wins over `.env` (Laravel's rule), so
 *   a later edit of `.env` did nothing until the container was recreated. The framework and
 *   strut.js read `/app/.env` on every start instead; `environment:` holds only what the
 *   container itself needs, and compose's own `${VAR}` interpolation reads `.env` through
 *   strut.js's `--env-file`;
 * - health checks on every service with state, so `docker compose up -d --wait` returns only
 *   when the database really accepts connections (init scripts included);
 * - the app runs as `${STRUT_UID}:${STRUT_GID}` (the host user on Linux), never as root;
 * - PostgreSQL gets an owner role (migrations) and a plain app role (NOSUPERUSER, NOBYPASSRLS).
 *
 * @module
 */
import { searchEngine } from '../add-ons.ts'
import { sqlIdentifier, testDatabaseName } from '../names.ts'
import { answersOf, type ProjectOptions } from '../options.ts'
import { projectPackages } from '../question-registry.ts'
import type { GeneratedFile } from './app-files.ts'

/** The pinned images: one line each (re-verify before a release). Mailpit: v1.33, 2026-11-07. */
export const IMAGES: Readonly<{
  node: string
  mysql: string
  postgres: string
  mailpit: string
  redis: string
  meilisearch: string
}> = Object.freeze({
  node: 'node:24',
  mysql: 'mysql:8.4',
  postgres: 'postgres:18-alpine',
  mailpit: 'axllent/mailpit:v1.33',
  // Both tags checked with `docker manifest inspect` on 2026-12-13.
  redis: 'redis:8-alpine',
  meilisearch: 'getmeili/meilisearch:v1.16',
} as const)

/**
 * The `VOLUME` paths each pinned image declares (`docker image inspect` / `docker buildx
 * imagetools inspect`, 2026-12-14). A container of such an image gets an ANONYMOUS volume at that
 * path unless the compose file mounts a named one there, and `docker compose down` (without `-v`)
 * leaves anonymous volumes behind for ever (issue #20: hundreds piled up on one computer). So the
 * generated compose file mounts a named volume at every path listed here; a test checks it for
 * every option combination. Re-check this list whenever {@link IMAGES} changes.
 */
export const IMAGE_VOLUMES: Readonly<Record<keyof typeof IMAGES, readonly string[]>> =
  Object.freeze({
    node: [],
    mysql: ['/var/lib/mysql'],
    postgres: ['/var/lib/postgresql'],
    mailpit: [],
    redis: [],
    meilisearch: [],
  })

/** The extra service containers an app's add-ons need in Docker mode (acceptance D-11). */
export interface ServiceContainers {
  /** `@strutvane/redis` is picked: a `redis` service, `REDIS_HOST=redis`. */
  readonly redis: boolean
  /**
   * `@strutvane/search` is picked WITH the Meilisearch engine: a `meilisearch` service. Search's
   * default engine is the database (no server), so picking search alone starts nothing.
   */
  readonly meilisearch: boolean
}

/**
 * Which add-on services Docker mode starts. None without Docker: there the add-ons use a server
 * on this machine, and the Ready box says so.
 *
 * @example
 * serviceContainers({ ...options, docker: true, features: ['redis'] }) // { redis: true, meilisearch: false }
 */
export function serviceContainers(options: ProjectOptions): ServiceContainers {
  const packages = options.docker ? projectPackages(answersOf(options)) : []
  return {
    redis: packages.includes('@strutvane/redis'),
    meilisearch: packages.includes('@strutvane/search') && searchEngine(options) === 'meilisearch',
  }
}

/** The named volume that holds `node_modules` inside the app container. */
export const NODE_MODULES_VOLUME = 'node-modules'

/**
 * Every named volume a generated compose file can declare. Compose names each one
 * `<project>_<key>` on the engine; the leftover check (`steps/docker-leftovers.ts`) looks for
 * exactly these names too, in case a volume lost its compose labels.
 */
export const COMPOSE_VOLUME_KEYS: readonly string[] = Object.freeze([
  NODE_MODULES_VOLUME,
  'db-data',
  'meilisearch-data',
])

/**
 * Every Docker file for these options, or an empty list without Docker.
 *
 * @example
 * dockerFiles({ ...options, docker: true }).map((f) => f.path)
 * // ['docker/compose.yaml', 'docker/initdb/create-test-database.sql']
 */
export function dockerFiles(options: ProjectOptions): GeneratedFile[] {
  if (!options.docker) return []
  const files: GeneratedFile[] = [{ path: 'docker/compose.yaml', content: renderCompose(options) }]
  if (options.database === 'mysql')
    files.push({ path: 'docker/initdb/create-test-database.sql', content: mysqlInit(options) })
  if (options.database === 'postgres')
    files.push({ path: 'docker/initdb/create-roles.sh', content: POSTGRES_INIT })
  return files
}

/**
 * The compose file for Docker mode.
 *
 * @example
 * renderCompose({ ...options, docker: true, database: 'mysql' }) // 'services:\n  app:\n    image: node:24 ...'
 */
export function renderCompose(options: ProjectOptions): string {
  const header = [
    `# Local development for ${options.name}: everything runs in containers (like Laravel Sail).`,
    '# Generated by create-strutvane; local only and git-ignored (ADR-0006). Settings and passwords come from .env.',
    '# Start: node strut services:up   Stop: node strut services:down   Any command: node strut <cmd>',
    '',
  ].join('\n')
  const database =
    options.database === 'mysql' ? MYSQL : options.database === 'postgres' ? POSTGRES : ''
  const dependsOn =
    options.database === 'sqlite' ? '' : '      db:\n        condition: service_healthy\n'
  const volumes = options.database === 'sqlite' ? '' : '  db-data:\n'
  const extra = serviceContainers(options)
  const services = `${extra.redis ? REDIS : ''}${extra.meilisearch ? MEILISEARCH : ''}`
  return `${header}services:
${app(dependsOn)}${database}${MAILPIT}${services}
volumes:
  ${NODE_MODULES_VOLUME}:
${volumes}${extra.meilisearch ? '  meilisearch-data:\n' : ''}`
}

/** The app service: idles, so every `node strut` command (and `npm run dev`) runs through exec. */
function app(dependsOn: string): string {
  return `  app:
    image: ${IMAGES.node}
    working_dir: /app
    # Runs as you on Linux (no root-owned files); Docker Desktop maps ownership on Windows/macOS.
    user: "\${STRUT_UID:-1000}:\${STRUT_GID:-1000}"
    init: true # stops in a second instead of ten (PID 1 forwards signals)
    command: ["sleep", "infinity"]
    environment:
      STRUTVANE_IN_CONTAINER: "1" # strut.js runs commands here instead of forwarding again
      APP_HOST: 0.0.0.0 # listen on the container network; the host side is 127.0.0.1 only
      HOME: /tmp # any UID can write here (npm cache, tool config)
      npm_config_cache: /tmp/.npm
      npm_config_update_notifier: "false"
      CHOKIDAR_USEPOLLING: "1" # file events do not cross Windows/macOS bind mounts reliably
      STRUT_WATCH_POLLING: "1"
    ports:
      - "127.0.0.1:\${APP_PORT:?set APP_PORT in .env}:\${APP_PORT:?set APP_PORT in .env}"
    volumes:
      - ..:/app
      - ${NODE_MODULES_VOLUME}:/app/node_modules
${dependsOn.length > 0 ? `    depends_on:\n${dependsOn}` : ''}`
}

const MYSQL = `  db:
    image: ${IMAGES.mysql}
    environment:
      MYSQL_DATABASE: \${DB_DATABASE:?set DB_DATABASE in .env}
      MYSQL_USER: \${DB_USERNAME:?set DB_USERNAME in .env}
      MYSQL_PASSWORD: \${DB_PASSWORD:?set DB_PASSWORD in .env (npm run setup generates it)}
      MYSQL_ROOT_PASSWORD: \${DB_ROOT_PASSWORD:?set DB_ROOT_PASSWORD in .env (npm run setup generates it)}
    ports:
      - "127.0.0.1:\${FORWARD_DB_PORT:?set FORWARD_DB_PORT in .env}:3306"
    volumes:
      - db-data:/var/lib/mysql
      - ./initdb:/docker-entrypoint-initdb.d:ro
    healthcheck:
      # TCP on 127.0.0.1: only the final server (after init scripts) listens there. The password
      # comes from the container's environment (MYSQL_PWD), never from argv.
      test: ["CMD-SHELL", "MYSQL_PWD=\\"$$MYSQL_ROOT_PASSWORD\\" mysqladmin ping -h 127.0.0.1 -u root --silent"]
      interval: 2s
      timeout: 5s
      retries: 90
      start_period: 5s
`

const POSTGRES = `  db:
    image: ${IMAGES.postgres}
    environment:
      # The image's superuser ("postgres") is only used by the init script and node strut db:shell,
      # never by the app. Named here (the image's default) so docker compose exec sees it too:
      # db:shell runs psql as POSTGRES_USER (acceptance D-09: it was empty, so psql tried "root").
      POSTGRES_USER: postgres
      # psql's default database for db:shell (the dev database); the init script names its own.
      PGDATABASE: \${DB_DATABASE:?set DB_DATABASE in .env}
      POSTGRES_PASSWORD: \${DB_ROOT_PASSWORD:?set DB_ROOT_PASSWORD in .env (npm run setup generates it)}
      STRUT_DB_NAME: \${DB_DATABASE:?set DB_DATABASE in .env}
      STRUT_DB_TEST_NAME: \${DB_TEST_DATABASE:?set DB_TEST_DATABASE in .env}
      STRUT_DB_OWNER: \${DB_MIGRATION_USERNAME:?set DB_MIGRATION_USERNAME in .env}
      STRUT_DB_OWNER_PASSWORD: \${DB_MIGRATION_PASSWORD:?set DB_MIGRATION_PASSWORD in .env (npm run setup generates it)}
      STRUT_DB_APP: \${DB_USERNAME:?set DB_USERNAME in .env}
      STRUT_DB_APP_PASSWORD: \${DB_PASSWORD:?set DB_PASSWORD in .env (npm run setup generates it)}
    ports:
      - "127.0.0.1:\${FORWARD_DB_PORT:?set FORWARD_DB_PORT in .env}:5432"
    volumes:
      - db-data:/var/lib/postgresql
      - ./initdb:/docker-entrypoint-initdb.d:ro
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -h 127.0.0.1 -U postgres"]
      interval: 2s
      timeout: 5s
      retries: 90
      start_period: 5s
`

const MAILPIT = `  mailpit:
    image: ${IMAGES.mailpit}
    # SMTP (1025) stays on the container network; only the inbox is published, to 127.0.0.1.
    ports:
      - "127.0.0.1:\${FORWARD_MAILPIT_PORT:-8025}:8025"
    healthcheck:
      test: ["CMD", "/mailpit", "readyz"]
      interval: 2s
      timeout: 5s
      retries: 30
`

const REDIS = `  redis:
    image: ${IMAGES.redis}
    # Only the app reaches it, on the compose network (REDIS_HOST=redis); nothing is published.
    healthcheck:
      test: ["CMD", "redis-cli", "ping"]
      interval: 2s
      timeout: 5s
      retries: 30
`

const MEILISEARCH = `  meilisearch:
    image: ${IMAGES.meilisearch}
    environment:
      MEILI_ENV: development
      MEILI_NO_ANALYTICS: "true"
    # Only the app reaches it, on the compose network (MEILISEARCH_HOST=http://meilisearch:7700).
    volumes:
      - meilisearch-data:/meili_data
    healthcheck:
      test: ["CMD", "curl", "-fs", "http://127.0.0.1:7700/health"]
      interval: 2s
      timeout: 5s
      retries: 30
`

/** MySQL: the image creates `DB_DATABASE` and `DB_USERNAME`; this adds the test database. */
function mysqlInit(options: ProjectOptions): string {
  const user = sqlIdentifier(options.name)
  const test = testDatabaseName(options.name)
  // The names are validated identifiers (letters, digits, _), so static SQL is safe here.
  return [
    '-- Test database for npm test, created once on the first start of the container.',
    `CREATE DATABASE IF NOT EXISTS ${test};`,
    `GRANT ALL PRIVILEGES ON ${test}.* TO '${user}'@'%';`,
    '',
  ].join('\n')
}

/**
 * PostgreSQL first-start script: an owner role for migrations and a plain app role, in the dev and
 * the test database. psql variables (`:"name"`, `:'value'`) quote identifiers and passwords, so
 * values from `.env` can never break out of the SQL.
 */
const POSTGRES_INIT = `#!/bin/sh
# Creates the owner and app roles and both databases on the first start (security review F-20).
set -eu

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres \\
  -v owner="$STRUT_DB_OWNER" -v owner_password="$STRUT_DB_OWNER_PASSWORD" \\
  -v app="$STRUT_DB_APP" -v app_password="$STRUT_DB_APP_PASSWORD" \\
  -v db="$STRUT_DB_NAME" -v test_db="$STRUT_DB_TEST_NAME" <<'EOSQL'
CREATE ROLE :"owner" LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE PASSWORD :'owner_password';
CREATE ROLE :"app" LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE PASSWORD :'app_password';
CREATE DATABASE :"db" OWNER :"owner";
CREATE DATABASE :"test_db" OWNER :"owner";
EOSQL

for database in "$STRUT_DB_NAME" "$STRUT_DB_TEST_NAME"; do
  psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$database" \\
    -v owner="$STRUT_DB_OWNER" -v app="$STRUT_DB_APP" <<'EOSQL'
ALTER SCHEMA public OWNER TO :"owner";
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO :"app";
ALTER DEFAULT PRIVILEGES FOR ROLE :"owner" IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO :"app";
ALTER DEFAULT PRIVILEGES FOR ROLE :"owner" IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO :"app";
EOSQL
done
`
