/**
 * "Your own database server" for real (blueprint §2.1, consistency rows 40-44): MySQL 8.4,
 * MariaDB 11 and PostgreSQL 18 run in throw-away containers that only play the part of a server
 * the developer runs (XAMPP, WAMP, MAMP, Laragon, Postgres.app, a cloud database). The installer
 * itself runs WITHOUT Docker, pointed at them by host and port, exactly like a user would.
 *
 * Isolation: unique container names (`cs-own-<kind>-<pid>-<random>`), ports chosen by Docker on
 * 127.0.0.1, everything removed in afterAll with its volumes (`docker rm -fv`), also when the run
 * is interrupted (test/support/docker-hygiene.ts). Skipped unless Docker runs Linux containers here.
 * The drivers (mysql2, pg) are installed from the npm registry, like a real first run.
 *
 * Setup only CHECKS your own server (`node strut migrate:status --json`): it never creates a
 * database. A missing one stops setup with the SQL to run once; the tests run it as the
 * administrator, then resume with `npm run setup` (`--resume`).
 */
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { parseEnv } from '../src/env-file.ts'
import { linuxDockerWorks } from './helpers/docker.ts'
import { tempFolder } from './helpers/fakes.ts'
import { localPackages } from './helpers/local-packages.ts'
import {
  containerLabels,
  removeContainerSync,
  sweepStaleContainers,
  trackContainer,
} from './support/docker-hygiene.ts'

const CLI = fileURLToPath(new URL('../src/cli.ts', import.meta.url))
const dockerWorks = linuxDockerWorks()
const suffix = `${process.pid.toString(36)}-${Math.random().toString(36).slice(2, 6)}`
const containers: { name: string; untrack: () => void }[] = []
// The Strutvane packages are local stand-ins (not on npm yet); the drivers come from the registry.
// Made on first use, not at import: without Docker the whole file is skipped and no hook runs,
// so a folder made at import would never be removed.
let packages: string | undefined
const localPackagesOnce = (): string => {
  packages ??= localPackages()
  return packages
}

const ROOT_PASSWORD = 'Root-Pass-4711'
const PG_PASSWORD = 'Pg-Super-4711'

/** Run docker and return its output (throws on failure, with the output). */
function docker(args: string[], timeout = 120_000): string {
  const result = spawnSync('docker', args, { encoding: 'utf8', timeout })
  if (result.status !== 0)
    throw new Error(`docker ${args.join(' ')} failed: ${result.stdout}${result.stderr}`)
  return result.stdout.trim()
}

/** Start a server container on a random 127.0.0.1 port; returns its name and host port. */
function startServer(
  kind: string,
  image: string,
  env: Record<string, string>,
  port: number,
): { name: string; port: number } {
  const name = `cs-own-${kind}-${suffix}`
  // Tracked before `docker run`: a run that times out half-way may still have created it.
  containers.push({ name, untrack: trackContainer(name) })
  docker([
    'run',
    '-d',
    ...containerLabels(),
    '--name',
    name,
    '-p',
    `127.0.0.1::${port}`,
    ...Object.entries(env).flatMap(([k, v]) => ['-e', `${k}=${v}`]),
    image,
  ])
  const mapped = docker(['port', name, `${port}/tcp`]).split('\n')[0] ?? ''
  return { name, port: Number(mapped.split(':').at(-1)) }
}

/** Wait until a command inside the container succeeds (the server accepts logins). */
function waitFor(name: string, command: string[], env: Record<string, string> = {}): void {
  const deadline = Date.now() + 180_000
  for (;;) {
    const result = spawnSync(
      'docker',
      ['exec', ...Object.entries(env).flatMap(([k, v]) => ['-e', `${k}=${v}`]), name, ...command],
      { encoding: 'utf8', timeout: 20_000 },
    )
    if (result.status === 0) return
    if (Date.now() > deadline)
      throw new Error(`${name} did not become ready: ${result.stdout}${result.stderr}`)
    spawnSync(process.execPath, ['-e', 'setTimeout(() => {}, 1500)'])
  }
}

/** A clean environment without the test runner's npm variables or git settings. */
function cleanEnvironment(extra: Record<string, string>): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {}
  for (const [key, value] of Object.entries(process.env)) {
    if (!/^(npm_|GIT_|CI$|STRUT_)/i.test(key)) env[key] = value
  }
  return { ...env, STRUT_LOCAL_PACKAGES: localPackagesOnce(), ...extra }
}

/** Run the real installer without Docker against a server; returns code, output and the .env. */
function install(
  name: string,
  flags: string[],
  env: Record<string, string> = {},
  root = tempFolder('cs-own-'),
) {
  const result = spawnSync(
    process.execPath,
    [
      CLI,
      name,
      '--yes',
      '--no-docker',
      '--no-git',
      '--stack',
      'api',
      // Email-link sign-in: auth is installed (B-20 refuses "none"), and no password is printed.
      '--sign-in',
      'magic-link',
      '--testing',
      'none',
      '--no-agents',
      '--features',
      'none',
      '--no-dev',
      ...flags,
    ],
    { cwd: root, env: cleanEnvironment(env), encoding: 'utf8', timeout: 600_000 },
  )
  const directory = join(root, name)
  return {
    code: result.status ?? -1,
    output: `${result.stdout}${result.stderr}`,
    directory,
    env: () => parseEnv(readFileSync(join(directory, '.env'), 'utf8')),
    resume: () => {
      const again = spawnSync(process.execPath, [CLI, '--resume', directory], {
        cwd: directory,
        env: cleanEnvironment(env),
        encoding: 'utf8',
        timeout: 600_000,
      })
      return { code: again.status ?? -1, output: `${again.stdout}${again.stderr}` }
    },
  }
}

afterAll(() => {
  for (const { name, untrack } of containers.splice(0)) {
    removeContainerSync(name)
    untrack()
  }
}, 180_000)

describe.runIf(dockerWorks)(
  'your own database server, without Docker mode (servers in throw-away containers)',
  () => {
    let mysql: { name: string; port: number }
    let mariadb: { name: string; port: number }
    let postgres: { name: string; port: number }

    beforeAll(async () => {
      // Containers of an earlier run of this suite that was killed before its cleanup.
      await sweepStaleContainers()
      mysql = startServer('mysql', 'mysql:8.4', { MYSQL_ROOT_PASSWORD: ROOT_PASSWORD }, 3306)
      mariadb = startServer(
        'mariadb',
        'mariadb:11.4',
        { MARIADB_ALLOW_EMPTY_ROOT_PASSWORD: '1' },
        3306,
      )
      postgres = startServer('pg', 'postgres:18-alpine', { POSTGRES_PASSWORD: PG_PASSWORD }, 5432)
      waitFor(mysql.name, ['mysql', '-h', '127.0.0.1', '-uroot', '-e', 'SELECT 1'], {
        MYSQL_PWD: ROOT_PASSWORD,
      })
      waitFor(mariadb.name, ['mariadb', '-h', '127.0.0.1', '-uroot', '-e', 'SELECT 1'])
      waitFor(postgres.name, ['pg_isready', '-h', '127.0.0.1', '-U', 'postgres'])
      // A user that may log in but not create databases (a shared host, a locked-down server).
      docker([
        'exec',
        '-e',
        `MYSQL_PWD=${ROOT_PASSWORD}`,
        mysql.name,
        'mysql',
        '-h',
        '127.0.0.1',
        '-uroot',
        '-e',
        "CREATE USER 'lim'@'%' IDENTIFIED BY 'Lim-Pass-4711'",
      ])
    }, 400_000)

    const mysqlSql = (sql: string) =>
      docker([
        'exec',
        '-e',
        `MYSQL_PWD=${ROOT_PASSWORD}`,
        mysql.name,
        'mysql',
        '-h',
        '127.0.0.1',
        '-uroot',
        '-N',
        '-B',
        '-e',
        sql,
      ])

    /**
     * The migrations setup ran in `database`: users, the cache and queue tables (G-07) and, since
     * these apps sign in by email link (B-20 refuses "none"), the two of @strutvane/auth.
     */
    const expectMigrationsRan = (database: string) => {
      const names = mysqlSql(`SELECT name FROM ${database}.migrations ORDER BY name`)
        .split(/\r?\n/)
        .filter(Boolean)
      expect(names).toHaveLength(5)
      expect(names.filter((name) => /_create_users_table|_auth_/.test(name))).toHaveLength(3)
    }

    /** The SQL lines setup printed for an administrator (the CREATE DATABASE ones). */
    const printedSql = (output: string): string[] =>
      output
        .split(/\r?\n/)
        .filter((line) => line.includes('CREATE DATABASE'))
        .map((line) => line.replace(/^[^C]*/, '').trim())

    const postgresSql = (sql: string, database = 'postgres') =>
      docker([
        'exec',
        '-e',
        `PGPASSWORD=${PG_PASSWORD}`,
        postgres.name,
        'psql',
        '-h',
        '127.0.0.1',
        '-U',
        'postgres',
        '-d',
        database,
        '-tAc',
        sql,
      ])

    it('MySQL: a missing database stops setup with the exact SQL (nothing is created); after an admin runs it, npm run setup finishes', () => {
      const run = install(
        'own-mysql',
        [
          '--db',
          'mysql',
          '--db-host',
          '127.0.0.1',
          '--db-port',
          String(mysql.port),
          '--db-user',
          'root',
        ],
        { STRUT_DB_PASSWORD: ROOT_PASSWORD },
      )
      expect(run.code, run.output).toBe(2)
      expect(run.output).toMatch(
        /The database own_mysql on MySQL at 127\.0\.0\.1:\d+ does not exist yet/,
      )
      expect(mysqlSql("SHOW DATABASES LIKE 'own_mysql%'")).toBe('') // fail closed: nothing created
      const sql = printedSql(run.output)
      expect(sql).toEqual([
        'CREATE DATABASE IF NOT EXISTS `own_mysql` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;',
        'CREATE DATABASE IF NOT EXISTS `own_mysql_test` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;',
      ])
      for (const line of sql) mysqlSql(line)
      const resumed = run.resume()
      expect(resumed.code, resumed.output).toBe(0)
      expect(resumed.output).toMatch(
        /MySQL at 127\.0\.0\.1:\d+: connected, database own_mysql ready/,
      )
      expect(run.env().get('DB_CONNECTION')).toBe('mysql')
      expectMigrationsRan('own_mysql')
      expect(`${run.output}${resumed.output}`).not.toContain(ROOT_PASSWORD)
    }, 600_000)

    it('MySQL: a wrong password stops with exit 2 and plain words, and the password is never shown', () => {
      const run = install(
        'own-wrongpw',
        [
          '--db',
          'mysql',
          '--db-host',
          '127.0.0.1',
          '--db-port',
          String(mysql.port),
          '--db-user',
          'root',
        ],
        { STRUT_DB_PASSWORD: 'Wrong-Pass-0815' },
      )
      expect(run.code, run.output).toBe(2)
      expect(run.output).toMatch(
        /MySQL refused the login for user "root": wrong user name or password/,
      )
      expect(run.output).not.toContain('Wrong-Pass-0815')
      expect(
        readFileSync(join(run.directory, '.strutvane', 'local', 'setup.json'), 'utf8'),
      ).not.toContain('Wrong-Pass-0815')
    }, 600_000)

    it('MySQL: a login without rights gets the SQL with a GRANT for the exact account; after an admin runs it, npm run setup finishes', () => {
      const run = install(
        'own-limited',
        [
          '--db',
          'mysql',
          '--db-host',
          '127.0.0.1',
          '--db-port',
          String(mysql.port),
          '--db-user',
          'lim',
        ],
        { STRUT_DB_PASSWORD: 'Lim-Pass-4711' },
      )
      expect(run.code, run.output).toBe(2)
      const sql = printedSql(run.output)
      expect(sql).toEqual([
        "CREATE DATABASE IF NOT EXISTS `own_limited` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; GRANT ALL PRIVILEGES ON `own_limited`.* TO 'lim'@'%';",
        "CREATE DATABASE IF NOT EXISTS `own_limited_test` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; GRANT ALL PRIVILEGES ON `own_limited_test`.* TO 'lim'@'%';",
      ])
      for (const line of sql) mysqlSql(line)
      const resumed = run.resume()
      expect(resumed.code, resumed.output).toBe(0)
      expectMigrationsRan('own_limited')
      expect(`${run.output}${resumed.output}`).not.toContain('Lim-Pass-4711')
    }, 600_000)

    it('MariaDB: works as mysql (the framework reads MariaDB through it); an empty local root password works, with a warning', () => {
      docker([
        'exec',
        mariadb.name,
        'mariadb',
        '-h',
        '127.0.0.1',
        '-uroot',
        '-e',
        'CREATE DATABASE own_maria',
      ])
      const run = install('own-maria', [
        '--db',
        'mysql',
        '--db-host',
        '127.0.0.1',
        '--db-port',
        String(mariadb.port),
        '--db-user',
        'root',
      ])
      expect(run.code, run.output).toBe(0)
      expect(run.output).toMatch(/No database password: fine for XAMPP/)
      expect(run.output).toMatch(/MySQL at 127\.0\.0\.1:\d+: connected, database own_maria ready/)
      expect(run.env().get('DB_CONNECTION')).toBe('mysql')
    }, 600_000)

    it('DB_URL (STRUT_DB_URL): parsed, written to .env only, never echoed', () => {
      mysqlSql('CREATE DATABASE url_app')
      const url = `mysql://root:${ROOT_PASSWORD}@127.0.0.1:${mysql.port}/url_app`
      const run = install('own-url', ['--db', 'mysql'], { STRUT_DB_URL: url })
      expect(run.code, run.output).toBe(0)
      expect(run.env().get('DB_URL')).toBe(url)
      expect(run.env().get('DB_DATABASE')).toBe('url_app')
      expect(run.output).not.toContain(ROOT_PASSWORD)
      expect(readFileSync(join(run.directory, '.env.example'), 'utf8')).not.toContain(ROOT_PASSWORD)
      expect(readFileSync(join(run.directory, 'strutvane.json'), 'utf8')).not.toContain(
        ROOT_PASSWORD,
      )
      expectMigrationsRan('url_app')
    }, 600_000)

    it('PostgreSQL: a missing database stops setup with CREATE DATABASE lines; after an admin runs them, npm run setup finishes', () => {
      const run = install(
        'own-pg',
        [
          '--db',
          'postgres',
          '--db-host',
          '127.0.0.1',
          '--db-port',
          String(postgres.port),
          '--db-user',
          'postgres',
        ],
        { STRUT_DB_PASSWORD: PG_PASSWORD },
      )
      expect(run.code, run.output).toBe(2)
      const sql = printedSql(run.output)
      expect(sql).toEqual(['CREATE DATABASE "own_pg";', 'CREATE DATABASE "own_pg_test";'])
      expect(postgresSql("SELECT count(*) FROM pg_database WHERE datname LIKE 'own_pg%'")).toBe('0')
      for (const line of sql) postgresSql(line)
      const resumed = run.resume()
      expect(resumed.code, resumed.output).toBe(0)
      const env = run.env()
      expect(env.get('DB_CONNECTION')).toBe('pgsql')
      expect(env.get('DB_USERNAME')).toBe('postgres') // the login you typed: nothing is swapped
      expect(
        postgresSql("SELECT count(*) FROM pg_tables WHERE tablename = 'migrations'", 'own_pg'),
      ).toBe('1')
      expect(`${run.output}${resumed.output}`).not.toContain(PG_PASSWORD)
    }, 600_000)
  },
)
