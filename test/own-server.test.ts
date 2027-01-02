/**
 * Your own database server without Docker (consistency rows 40-44), with faked programs: the
 * Docker-aware default of question 14, the recovery menu after a Docker problem, connection
 * details (defaults, empty passwords, DB_URL), and how setup checks the server with the
 * framework's `node strut migrate:status --json` (it creates nothing: there is no db:prepare).
 * The same flows run for real against MySQL, MariaDB and PostgreSQL in own-server.e2e.test.ts.
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseEnv } from '../src/env-file.ts'
import { type InstallerEnvironment, main } from '../src/main.ts'
import { parseDatabaseUrl } from '../src/options.ts'
import { loadState } from '../src/setup-state.ts'
import { unreachableMessage } from '../src/steps/database.ts'
import { recoveryChoices } from '../src/steps/recovery.ts'
import {
  describeCall,
  fakeEnvironment,
  RECOMMENDED_ANSWERS,
  scriptedPrompter,
  tempFolder,
} from './helpers/fakes.ts'
import { fakePrograms, type ProgramOverrides, statusEnvelope } from './helpers/programs.ts'

async function create(
  argv: string[],
  overrides: ProgramOverrides = {},
  extra: Partial<InstallerEnvironment> = {},
) {
  const cwd = tempFolder()
  const world = fakePrograms(overrides)
  // --no-agents: AI assistants (on by default) would add @strutvane/agent-tools' installer run,
  // which these tests don't follow (test/ready-addons.test.ts and main-flow do).
  const run = fakeEnvironment({
    cwd,
    argv: ['acme', ...argv, '--no-agents'],
    spawn: world.spawn,
    ...extra,
  })
  const code = await main(run.environment)
  const directory = join(cwd, 'acme')
  return {
    code,
    directory,
    world,
    output: run.output,
    env: () => parseEnv(readFileSync(join(directory, '.env'), 'utf8')),
  }
}

const dockerDown: ProgramOverrides = {
  docker: (spec) =>
    spec.args[0] === 'info'
      ? { code: 1, output: 'Cannot connect to the Docker daemon' }
      : undefined,
}

describe('question 14: Docker is the default only when it is running (never required)', () => {
  it('Docker not running: --yes sets up MySQL on your own server (127.0.0.1:3306, root), never Docker', async () => {
    const result = await create(['--yes', '--no-git'], dockerDown)
    expect(result.code).toBe(0)
    expect(result.world.calls.map(describeCall)).toEqual([
      'docker info',
      'npm install',
      'strut migrate:status',
      'strut auth:migration',
      'strut cache:table',
      'strut queue:table',
      'strut migrate',
    ])
    expect(result.env().get('DB_HOST')).toBe('127.0.0.1')
    expect(result.env().get('DB_USERNAME')).toBe('root')
    expect(result.env().get('DB_SSLMODE')).toBe('prefer')
    expect(existsSync(join(result.directory, 'docker'))).toBe(false)
    expect(result.output()).toMatch(/No database password: fine for XAMPP/)
  })

  it('Docker running Windows containers counts as "not usable": --yes sets up your own server', async () => {
    const result = await create(['--yes', '--no-git'], {
      docker: (spec) => (spec.args[0] === 'info' ? { output: '29.8.2 windows\n' } : undefined),
    })
    expect(result.code).toBe(0)
    expect(result.world.calls.map(describeCall)).toEqual([
      'docker info',
      'npm install',
      'strut migrate:status',
      'strut auth:migration',
      'strut cache:table',
      'strut queue:table',
      'strut migrate',
    ])
    expect(existsSync(join(result.directory, 'docker'))).toBe(false)
  })

  it('interactive: the Docker question starts on "Without Docker" when Docker is not running', async () => {
    const { prompter, initials } = scriptedPrompter({
      ...RECOMMENDED_ANSWERS,
      docker: 'host',
      dbHost: '',
      dbPort: '',
      dbName: '',
      dbUser: '',
      dbPassword: '',
      review: 'create',
      dev: false,
    })
    const result = await create(['--no-git'], dockerDown, { interactiveTerminal: true, prompter })
    expect(result.code).toBe(0)
    expect(initials['docker']).toBe('host')
  })

  it('a server on another computer needs a password: CI stops before writing anything', async () => {
    const result = await create(['--yes', '--no-docker', '--db-host', 'db.example.com'])
    expect(result.code).toBe(1)
    expect(result.output()).toMatch(
      /a database server on another computer needs a password: set STRUT_DB_PASSWORD/,
    )
    expect(existsSync(result.directory)).toBe(false)
  })

  it('interactive: an empty password for a remote host is asked again', async () => {
    const { prompter, infos } = scriptedPrompter({
      ...RECOMMENDED_ANSWERS,
      docker: 'host',
      dbHost: 'db.example.com',
      dbPort: '',
      dbName: '',
      dbUser: 'shop',
      dbPassword: ['', 'Shop-Pass-4711'],
      review: 'create',
      dev: false,
    })
    const result = await create(['--no-git'], {}, { interactiveTerminal: true, prompter })
    expect(result.code).toBe(0)
    expect(infos.join('\n')).toMatch(/another computer needs a password/)
    expect(result.env().get('DB_PASSWORD')).toBe('Shop-Pass-4711')
  })
})

describe('after a Docker problem: your own server first, then Docker, then SQLite', () => {
  it('offers the choices in that order', () => {
    for (const kind of ['docker-missing', 'docker-stopped'] as const) {
      expect(recoveryChoices(kind).map((choice) => choice.value)).toEqual([
        'own-server',
        'start-docker',
        'sqlite',
        'retry',
        'skip',
        'stop',
      ])
    }
    expect(recoveryChoices('database-connection').map((choice) => choice.value)).toEqual([
      'edit-connection',
      'retry',
      'skip',
      'stop',
    ])
  })

  it('"Use my own database server": asks the details, rewrites .env (password there only), installs, then checks the server', async () => {
    const { prompter } = scriptedPrompter({
      ...RECOMMENDED_ANSWERS,
      docker: 'docker',
      review: 'create',
      'recover:database': 'own-server',
      dbHost: '',
      dbPort: '3307',
      dbName: '',
      dbUser: '',
      dbPassword: 'Xampp-Pass-4711',
      dev: false,
    })
    // Docker answers the first probe (so Docker mode is the default) but is stopped at setup time.
    const result = await create(
      ['--no-git'],
      {
        docker: (spec, nth) =>
          spec.args[0] === 'info' && nth > 1
            ? { code: 1, output: 'Cannot connect to the Docker daemon' }
            : undefined,
      },
      {
        interactiveTerminal: true,
        prompter,
      },
    )
    expect(result.code).toBe(0)
    const calls = result.world.calls.map(describeCall)
    expect(calls.slice(calls.indexOf('npm install'))).toEqual([
      'npm install',
      'strut migrate:status',
      'strut auth:migration',
      'strut cache:table',
      'strut queue:table',
      'strut migrate',
    ])
    const env = result.env()
    expect(env.get('DB_HOST')).toBe('127.0.0.1')
    expect(env.get('DB_PORT')).toBe('3307')
    expect(env.get('DB_USERNAME')).toBe('root')
    expect(env.get('DB_PASSWORD')).toBe('Xampp-Pass-4711')
    expect(env.get('COMPOSE_PROJECT_NAME')).toBeUndefined() // commented out
    expect(existsSync(join(result.directory, 'docker'))).toBe(false)
    expect(
      JSON.parse(readFileSync(join(result.directory, 'strutvane.json'), 'utf8')).answers.docker,
    ).toBe(false)
    expect(
      JSON.parse(readFileSync(join(result.directory, 'strutvane.json'), 'utf8')).answers,
    ).toMatchObject({ docker: false, dbPort: 3307, dbUser: 'root' })
    for (const file of ['.env.example', 'strutvane.json', '.strutvane/local/setup.json'])
      expect(readFileSync(join(result.directory, file), 'utf8')).not.toContain('Xampp-Pass-4711')
    expect(result.output()).not.toContain('Xampp-Pass-4711')
  })
})

describe('setup checks your own server with `node strut migrate:status --json` (nothing is created)', () => {
  const own = ['--yes', '--no-docker', '--no-git']
  const failing = (error: string) => ({
    strut: (spec: { readonly args: readonly string[] }) =>
      spec.args.includes('migrate:status') ? statusEnvelope({ error }) : undefined,
  })

  it('runs the framework command (never db:prepare) with the passwords redacted, and says it connected', async () => {
    const result = await create(own, {}, { env: { STRUT_DB_PASSWORD: 'Own-Pass-4711' } })
    expect(result.code).toBe(0)
    const status = result.world.calls.find((call) => call.args.includes('migrate:status'))
    expect(status?.args).toEqual(['strut.js', 'migrate:status', '--json'])
    expect(status?.redact).toEqual(expect.arrayContaining(['Own-Pass-4711']))
    expect(result.world.calls.some((call) => call.args.includes('db:prepare'))).toBe(false)
    expect(result.output()).toMatch(/MySQL at 127\.0\.0\.1:3306: connected, database acme ready/)
    // The login you typed stays; the owner-role keys are listed empty (migrations use DB_USERNAME).
    expect(result.env().get('DB_USERNAME')).toBe('root')
    expect(result.env().get('DB_MIGRATION_USERNAME')).toBe('') // listed, empty (decision #132)
  })

  it('a missing database: the exact SQL for it and the test database, exit 2, migrate waits', async () => {
    const result = await create(own, failing("Unknown database 'acme'"))
    expect(result.code).toBe(2)
    expect(result.output()).toMatch(
      /The database acme on MySQL at 127\.0\.0\.1:3306 does not exist yet/,
    )
    expect(result.output()).toMatch(/Strutvane does not create databases/)
    expect(result.output()).toContain(
      'CREATE DATABASE IF NOT EXISTS `acme` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;',
    )
    expect(result.output()).toContain(
      'CREATE DATABASE IF NOT EXISTS `acme_test` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;',
    )
    expect(result.output()).not.toContain('GRANT') // root may already do everything
    expect(loadState(result.directory).steps.database.status).toBe('failed')
    expect(loadState(result.directory).steps.migrate.status).toBe('pending')
  })

  it('a login without rights on the database: the SQL grants it to the exact account the server named', async () => {
    const result = await create(
      [...own, '--db-user', 'lim'],
      failing("Access denied for user 'lim'@'%' to database 'acme'"),
      { env: { STRUT_DB_PASSWORD: 'Lim-Pass-4711' } },
    )
    expect(result.code).toBe(2)
    expect(result.output()).toContain(
      "CREATE DATABASE IF NOT EXISTS `acme` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; GRANT ALL PRIVILEGES ON `acme`.* TO 'lim'@'%';",
    )
    expect(result.output()).not.toContain('Lim-Pass-4711')
  })

  it('a refused login is explained in plain words; interactive "Change the connection details" fixes it', async () => {
    let attempts = 0
    const { prompter } = scriptedPrompter({
      ...RECOMMENDED_ANSWERS,
      docker: 'host',
      dbHost: '',
      dbPort: '',
      dbName: '',
      dbUser: '',
      dbPassword: ['Wrong-Pass-0815', 'Right-Pass-4711'],
      review: 'create',
      'recover:database': 'edit-connection',
      dev: false,
    })
    const result = await create(
      ['--no-git'],
      {
        strut: (spec) => {
          if (!spec.args.includes('migrate:status')) return undefined
          attempts += 1
          return attempts === 1
            ? statusEnvelope({
                error: "Access denied for user 'root'@'172.17.0.1' (using password: YES)",
              })
            : statusEnvelope()
        },
      },
      { interactiveTerminal: true, prompter },
    )
    expect(result.code).toBe(0)
    expect(result.output()).toMatch(/MySQL refused the login for user "root"/)
    expect(result.env().get('DB_PASSWORD')).toBe('Right-Pass-4711')
    expect(result.output()).not.toMatch(/Wrong-Pass-0815|Right-Pass-4711/)
  })

  it('PostgreSQL: a missing database gets CREATE DATABASE ... OWNER for a login that is not postgres', async () => {
    const result = await create(
      [...own, '--db', 'postgres', '--db-user', 'shop'],
      failing('database "acme" does not exist'),
      { env: { STRUT_DB_PASSWORD: 'Pg-Pass-4711' } },
    )
    expect(result.code).toBe(2)
    expect(result.output()).toContain('CREATE DATABASE "acme" OWNER "shop";')
    expect(result.output()).toContain('CREATE DATABASE "acme_test" OWNER "shop";')
    expect(result.env().get('DB_USERNAME')).toBe('shop')
  })

  it('PostgreSQL with teams: a loud note that row-level security skips superusers', async () => {
    const result = await create(
      [...own, '--db', 'postgres', '--teams'],
      {},
      {
        env: { STRUT_DB_PASSWORD: 'Pg-Super-4711' },
      },
    )
    expect(result.code).toBe(0)
    expect(result.output()).toMatch(/row-level security does not apply to a superuser/)
  })

  it('a server that does not answer fails closed with the framework message and the log', async () => {
    const result = await create(own, failing('connect ETIMEDOUT 127.0.0.1:3306'))
    expect(result.code).toBe(2)
    expect(result.output()).toMatch(
      /node strut migrate:status could not reach MySQL at 127\.0\.0\.1:3306 \(exit code 1\): connect ETIMEDOUT/,
    )
    expect(loadState(result.directory).steps.database.status).toBe('failed')
  })

  it('a message that echoes a password or the DB_URL is redacted on screen and in the log', async () => {
    const url = 'mysql://root:p%40ss-Url-4711@127.0.0.1:3307/shop'
    const result = await create(
      own,
      failing(`bad connection ${url} (password p@ss-Url-4711, raw p%40ss-Url-4711)`),
      { env: { STRUT_DB_URL: url } },
    )
    expect(result.code).toBe(2)
    expect(result.output()).toMatch(/bad connection \[redacted\]/)
    expect(result.output()).not.toMatch(/p@ss-Url-4711|p%40ss-Url-4711/)
    const status = result.world.calls.find((call) => call.args.includes('migrate:status'))
    expect(status?.redact).toEqual([url, 'p%40ss-Url-4711', 'p@ss-Url-4711'])
  })
})

describe('connection details', () => {
  it('DB_URL: parsed and checked, and a problem never repeats the URL or its password', () => {
    expect(parseDatabaseUrl('mysql://root:p%40ss@127.0.0.1:3307/shop?sslmode=require')).toEqual({
      database: 'mysql',
      host: '127.0.0.1',
      port: 3307,
      name: 'shop',
      user: 'root',
      password: 'p@ss',
      sslMode: 'require',
    })
    const postgresUrl = 'postgresql://app:x@db.example.com/shop' // trufflehog:ignore (fake DSN)
    expect(parseDatabaseUrl(postgresUrl)).toMatchObject({
      database: 'postgres',
      port: 5432,
    })
    for (const bad of [
      'not a url Secret-1',
      'http://root:Secret-1@h/db', // trufflehog:ignore
      'mysql://root:Secret-1@h/',
      'mysql://root:Secret-1@h/db?sslmode=maybe',
    ]) {
      const problem = parseDatabaseUrl(bad)
      expect(typeof problem).toBe('string')
      expect(String(problem)).not.toContain('Secret-1')
    }
  })

  it('CI: STRUT_DB_URL fills the connection; the URL lands in .env only, never in output or committed files', async () => {
    const url = 'mysql://root:Url-Pass-4711@127.0.0.1:3307/shop'
    const result = await create(
      ['--yes', '--no-docker', '--no-git'],
      {},
      { env: { STRUT_DB_URL: url } },
    )
    expect(result.code).toBe(0)
    expect(result.env().get('DB_URL')).toBe(url)
    expect(result.env().get('DB_DATABASE')).toBe('shop')
    expect(result.output()).not.toContain('Url-Pass-4711')
    for (const file of ['.env.example', 'strutvane.json', '.strutvane/local/setup.json'])
      expect(readFileSync(join(result.directory, file), 'utf8')).not.toContain('Url-Pass-4711')
  })

  it('plain-language messages when nothing answers, with the MAMP port on a Mac', () => {
    expect(unreachableMessage('refused', 'MySQL', '127.0.0.1', 3306, 'darwin')).toMatch(
      /XAMPP, WAMP, MAMP or Laragon control panel.*MAMP the port is 8889/,
    )
    expect(unreachableMessage('refused', 'MySQL', '127.0.0.1', 3306, 'win32')).not.toMatch(/8889/)
    expect(unreachableMessage('not-found', 'MySQL', 'db.exmaple.com', 3306, 'linux')).toMatch(
      /"db.exmaple.com" was not found/,
    )
    expect(unreachableMessage('timeout', 'PostgreSQL', '10.0.0.9', 5432, 'linux')).toMatch(
      /firewall, a VPN/,
    )
  })
})
