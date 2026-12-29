/**
 * The sign-in features chosen at install time are LIVE in the generated app, on the REAL
 * `@strutvane/framework` and `@strutvane/auth` (not the stand-ins).
 *
 * Why this exists: up to the 0.2 train the skeleton's `config/index.ts` did not register
 * `config/auth.ts`, so auth booted with its package defaults. Two-factor and email verification,
 * picked in the installer and written into `config/auth.ts`, were off at runtime: their routes
 * answered 404, and an account whose address was never confirmed could sign in. The stand-in
 * packages cannot see that (they have no routes), so this suite installs the real ones.
 *
 * Opt-in, because CI never sees a sibling checkout and installs only published versions:
 * - `STRUT_AUTH_TARBALL` (an `npm pack` of an auth worktree), plus `STRUT_FRAMEWORK_TARBALL`
 *   (else the framework comes from the registry at FRAMEWORK_VERSION); or
 * - `STRUT_E2E_REGISTRY=1`: both from the registry, at the ranges this installer writes.
 * How: the installer creates the app on the stand-ins (`STRUT_LOCAL_PACKAGES`), then the real
 * packages replace them as tarball installs and the installer's own migrate step runs again
 * (`node strut setup`). Why not the real packages through `STRUT_LOCAL_PACKAGES`: those become
 * `file:` folder links, and the framework refuses to load a package's commands from outside
 * node_modules (a link resolves outside it), so `auth:migration` would be "Unknown command".
 */
import { type ChildProcess, spawn, spawnSync } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { stripVTControlCharacters } from 'node:util'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { parseEnv } from '../src/env-file.ts'
import { resolveNpmCli } from '../src/npm-cli.ts'
import { AUTH_RANGE, FRAMEWORK_VERSION } from '../src/version.ts'
import { tempFolder } from './helpers/fakes.ts'
import { localPackages } from './helpers/local-packages.ts'

const CLI = fileURLToPath(new URL('../src/cli.ts', import.meta.url))
const STAND_INS = fileURLToPath(new URL('./fixtures/packages', import.meta.url))
const NPM = resolveNpmCli(process.env, process.execPath)
const AUTH_TARBALL = process.env['STRUT_AUTH_TARBALL']
const FRAMEWORK_TARBALL = process.env['STRUT_FRAMEWORK_TARBALL']
const REGISTRY = process.env['STRUT_E2E_REGISTRY'] === '1'
const ENABLED = REGISTRY || (AUTH_TARBALL !== undefined && existsSync(AUTH_TARBALL))
/** A test-only password (never a real one), for the account this suite creates. */
const PASSWORD = 'correct horse battery staple 42' // trufflehog:ignore

function run(command: string, args: readonly string[], cwd: string, env: NodeJS.ProcessEnv) {
  const result = spawnSync(command, [...args], {
    cwd,
    env,
    encoding: 'utf8',
    timeout: 900_000,
    windowsHide: true,
  })
  return {
    code: result.status ?? -1,
    output: stripVTControlCharacters(`${result.stdout}${result.stderr}`),
  }
}

/** `npm pack <spec>` into `folder`; the tarball's path. */
function packFromRegistry(spec: string, folder: string): string {
  const packed = run(process.execPath, [NPM, 'pack', spec, '--json'], folder, process.env)
  expect(packed.code, packed.output).toBe(0)
  const [first] = JSON.parse(packed.output.slice(packed.output.indexOf('['))) as {
    filename: string
  }[]
  if (first === undefined) throw new Error(`npm pack ${spec} named no file`)
  return join(folder, first.filename)
}

/**
 * Copy `tarballs` into the app's git-ignored `.strutvane/local/real/` and install them there. A
 * tarball spec is unpacked into node_modules (never linked), so the framework loads its commands.
 */
function installReal(directory: string, tarballs: readonly string[], env: NodeJS.ProcessEnv) {
  const folder = join(directory, '.strutvane', 'local', 'real')
  mkdirSync(folder, { recursive: true })
  const specs = tarballs.map((tarball) => {
    cpSync(resolve(tarball), join(folder, basename(tarball)))
    return `./.strutvane/local/real/${basename(tarball)}`
  })
  const installed = run(process.execPath, [NPM, 'install', ...specs], directory, env)
  expect(installed.code, installed.output).toBe(0)
}

/**
 * Undo what the stand-ins migrated, so the installer's migrate step runs again on the real
 * packages: an empty SQLite file, no stand-in auth migrations, and `migrate` pending again.
 */
function resetMigrations(directory: string): void {
  const database = join(directory, 'database')
  for (const suffix of ['-wal', '-shm']) {
    rmSync(join(database, `database.sqlite${suffix}`), { force: true })
  }
  writeFileSync(join(database, 'database.sqlite'), '')
  for (const name of readdirSync(join(STAND_INS, 'strutvane-auth', 'migrations'))) {
    rmSync(join(database, 'migrations', name), { force: true })
  }
  // The stand-in's cache and queue table migrations too: the real framework writes its own.
  for (const name of readdirSync(join(database, 'migrations'))) {
    if (/_create_(cache|queue)_tables\.ts$/.test(name))
      rmSync(join(database, 'migrations', name), { force: true })
  }
  const statePath = join(directory, '.strutvane', 'local', 'setup.json')
  const state = JSON.parse(readFileSync(statePath, 'utf8')) as {
    steps: Record<string, { status: string }>
  }
  state.steps['migrate'] = { status: 'pending' }
  writeFileSync(statePath, `${JSON.stringify(state, null, 2)}\n`)
}

/** Start a server process and resolve once it prints its URL. */
function started(child: ChildProcess): Promise<ChildProcess> {
  return new Promise((resolveStart, reject) => {
    let output = ''
    const timer = setTimeout(() => reject(new Error(`the app did not start: ${output}`)), 120_000)
    const seen = (chunk: Buffer) => {
      output += chunk.toString()
      // The real dev server prints http://127.0.0.1:<port>; other builds print localhost.
      if (/http:\/\/(?:localhost|127\.0\.0\.1):/.test(output)) {
        clearTimeout(timer)
        resolveStart(child)
      }
    }
    child.stdout?.on('data', seen)
    child.stderr?.on('data', seen)
  })
}

const children: ChildProcess[] = []
afterAll(() => {
  for (const child of children) child.kill()
})

describe.skipIf(!ENABLED)(
  'sign-in features from the installer are live on the real packages (STRUT_AUTH_TARBALL or STRUT_E2E_REGISTRY=1)',
  () => {
    // Made in beforeAll, not while collecting: when the suite is skipped no hook runs, so a folder
    // made here would never be removed.
    let root = ''
    let directory = ''
    beforeAll(() => {
      root = tempFolder('cs-auth-features-')
      directory = join(root, 'acme-auth')
    })
    let env: NodeJS.ProcessEnv = {}

    it('creates an API app with sign-in on the real framework and auth', () => {
      const packs = tempFolder('cs-packs-')
      const framework =
        FRAMEWORK_TARBALL !== undefined && !REGISTRY
          ? FRAMEWORK_TARBALL
          : packFromRegistry(`@strutvane/framework@${FRAMEWORK_VERSION}`, packs)
      const auth =
        AUTH_TARBALL !== undefined && !REGISTRY
          ? AUTH_TARBALL
          : packFromRegistry(`@strutvane/auth@${AUTH_RANGE}`, packs)
      env = {
        ...process.env,
        CI: '1',
        npm_config_audit: 'false',
        npm_config_fund: 'false',
        npm_config_update_notifier: 'false',
        STRUT_LOCAL_PACKAGES: localPackages(),
      }
      const created = run(
        process.execPath,
        // --no-agents: no stand-in for @strutvane/agent-tools, a catalogue add-on (test/e2e.test.ts).
        [CLI, 'acme-auth', '--yes', '--db', 'sqlite', '--stack', 'api', '--no-git', '--no-agents'],
        root,
        env,
      )
      expect(created.code, created.output).toBe(0)
      installReal(directory, [framework, auth], env)
      resetMigrations(directory)
      const setup = run(process.execPath, ['strut.js', 'setup'], directory, env)
      expect(setup.code, setup.output).toBe(0)
      const migrations = readdirSync(join(directory, 'database', 'migrations')).join(' ')
      expect(migrations).toMatch(/auth/)
      // G-07: the "database" cache answer: the real cache:table and queue:table ran, migrate
      // applied them, and .env names the stores that now have tables.
      expect(migrations).toMatch(/_create_cache_tables\.ts/)
      expect(migrations).toMatch(/_create_queue_tables\.ts/)
      const dotenv = readFileSync(join(directory, '.env'), 'utf8')
      expect(dotenv).toMatch(/^CACHE_STORE=database$/m)
      expect(dotenv).toMatch(/^QUEUE_CONNECTION=database$/m)
      const tablesDb = new DatabaseSync(join(directory, 'database', 'database.sqlite'), {
        readOnly: true,
      })
      try {
        const tables = tablesDb
          .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
          .all()
          .map((row) => String(row['name']))
        expect(tables).toEqual(expect.arrayContaining(['cache', 'cache_locks', 'jobs']))
      } finally {
        tablesDb.close()
      }
      // What the installer wrote: two-factor and verification on (the Recommended answers).
      const authConfig = readFileSync(join(directory, 'config', 'auth.ts'), 'utf8')
      expect(authConfig).toMatch(/"twoFactor": true/)
      expect(authConfig).toMatch(/"emailVerification": true/)
      // And the app loads it: config/index.ts registers config/auth.ts.
      expect(readFileSync(join(directory, 'config', 'index.ts'), 'utf8')).toContain(
        'auth: defineConfig(() => authSettings)',
      )
    }, 1_200_000)

    it('an account whose address is not confirmed yet exists', () => {
      const created = run(
        process.execPath,
        [
          'strut.js',
          'auth:user:create',
          '--email',
          'unverified@example.test',
          '--name',
          'Unverified',
          '--password-env',
          'IT_PASSWORD',
        ],
        directory,
        { ...env, IT_PASSWORD: PASSWORD },
      )
      expect(created.code, created.output).toBe(0)
      const db = new DatabaseSync(join(directory, 'database', 'database.sqlite'))
      try {
        // As if the confirmation mail was never clicked, whatever the command does by default.
        db.prepare('UPDATE users SET email_verified_at = NULL WHERE email = ?').run(
          'unverified@example.test',
        )
      } finally {
        db.close()
      }
    }, 300_000)

    it('two-factor and verification routes are live (refused, not 404); an unverified account cannot sign in', async () => {
      const port = Number(parseEnv(readFileSync(join(directory, '.env'), 'utf8')).get('APP_PORT'))
      const dev = await started(
        spawn(process.execPath, ['strut.js', 'dev'], { cwd: directory, env, windowsHide: true }),
      )
      children.push(dev)
      const base = `http://127.0.0.1:${port}`
      const post = (path: string) =>
        fetch(`${base}${path}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: base },
          body: '{}',
        })
      // The control: a route auth does not have is 404, so a 404 below really means "off".
      expect((await post('/api/auth/no-such-feature')).status).toBe(404)
      for (const path of [
        '/api/auth/user/two-factor-authentication',
        '/api/auth/email/verification-notification',
      ]) {
        // Signed out, a live route refuses (401, or 403 from the session guard). 404 would mean
        // the feature is off: config/auth.ts was not loaded.
        expect([401, 403], path).toContain((await post(path)).status)
      }
      const signIn = await fetch(`${base}/api/auth/sign-in`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: base },
        body: JSON.stringify({ email: 'unverified@example.test', password: PASSWORD }),
      })
      expect(signIn.status).toBe(403)
      expect(((await signIn.json()) as { code?: string }).code).toBe('email_not_verified')
      dev.kill()
    }, 300_000)
  },
)
