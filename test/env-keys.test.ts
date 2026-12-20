/**
 * Decision #132 in the generated app: `.env` and `.env.example` list every key the framework,
 * the app's config files and `@strutvane/redis` read, in every setup (Docker, SQLite, your own
 * server); `.env.example` holds no secret; Docker-mode PostgreSQL gives migrations the owner role
 * its init script creates, and your own server leaves the owner-role keys empty, explained.
 *
 * The framework's and Redis' keys come from test/fixtures/framework-env-keys.ts (copied from their
 * sources); the config files' keys are read from the vendored skeleton, so a skeleton update is
 * checked too.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseEnv } from '../src/env-file.ts'
import { postgresRoles } from '../src/names.ts'
import { type ProjectOptions, resolveOptions } from '../src/options.ts'
import { renderProject } from '../src/templates/project.ts'
import {
  DEFAULT_CONNECTION_KEYS,
  FRAMEWORK_DIRECT_KEYS,
  FRAMEWORK_DOCUMENTED_KEYS,
  NOT_ENV_FILE_KEYS,
  REDIS_KEYS,
} from './fixtures/framework-env-keys.ts'

const CONFIG = join(import.meta.dirname, '..', 'skeleton', 'template', 'config')

/** Every key the vendored skeleton's config files read with the `env` helper. */
function keysReadByConfig(): Set<string> {
  const keys = new Set<string>()
  for (const name of readdirSync(CONFIG).filter((file) => file.endsWith('.ts'))) {
    const text = readFileSync(join(CONFIG, name), 'utf8')
    for (const match of text.matchAll(
      /env\.(?:string|optional|integer|boolean|oneOf|url)\(\s*'([A-Z][A-Z0-9_]*)'/g,
    ))
      keys.add(match[1] ?? '')
  }
  return keys
}

const options = (extra: Parameters<typeof resolveOptions>[0] = {}): ProjectOptions =>
  resolveOptions({ name: 'acme-portal', ...extra }, '/code')

/** The setups an app can start in. */
const SETUPS: readonly (readonly [string, Parameters<typeof resolveOptions>[0]])[] = [
  ['Docker MySQL', { database: 'mysql' }],
  ['Docker PostgreSQL', { database: 'postgres' }],
  ['Docker SQLite', { database: 'sqlite' }],
  ['SQLite without Docker', { database: 'sqlite', docker: false }],
  ['own MySQL server', { database: 'mysql', docker: false, dbHost: '127.0.0.1' }],
  ['own PostgreSQL server', { database: 'postgres', docker: false, dbHost: 'db.example.com' }],
]

/** The two env files of a generated project, as text. */
function envFiles(extra: Parameters<typeof resolveOptions>[0]): {
  env: string
  example: string
} {
  const project = renderProject(options(extra), { dbPassword: 'Typed-Pass-4711' })
  const text = (path: string): string => project.find((file) => file.path === path)?.content ?? ''
  return { env: text('.env'), example: text('.env.example') }
}

/** Keys whose value is a secret or holds one (a URL can carry a password). */
const SECRET = /^(APP_KEY|APP_PREVIOUS_KEYS)$|^(?!APP_URL$).*_URL$|PASSWORD|SECRET|TOKEN|API_KEY/

const REQUIRED = [
  ...keysReadByConfig(),
  ...DEFAULT_CONNECTION_KEYS,
  ...FRAMEWORK_DIRECT_KEYS,
  ...REDIS_KEYS,
]

describe('.env and .env.example list every key (decision #132)', () => {
  it('finds the keys the config files read (the scan itself works)', () => {
    const keys = keysReadByConfig()
    for (const key of ['APP_KEY', 'DB_CONNECTION', 'LOG_CHANNEL', 'SESSION_COOKIE'])
      expect(keys, key).toContain(key)
  })

  for (const [name, extra] of SETUPS) {
    it(`${name}: every key is set in both files, each once`, () => {
      const files = envFiles(extra)
      for (const [file, text] of Object.entries(files)) {
        const active = text.split('\n').filter((line) => /^[A-Z][A-Z0-9_]*=/.test(line))
        const keys = active.map((line) => line.slice(0, line.indexOf('=')))
        expect(new Set(keys).size, `${file}: a key appears twice`).toBe(keys.length)
        for (const key of REQUIRED) expect(keys, `${file} (${name})`).toContain(key)
        for (const key of NOT_ENV_FILE_KEYS) expect(keys, `${file} (${name})`).not.toContain(key)
        // Documented, never set: one commented-out line each.
        for (const key of FRAMEWORK_DOCUMENTED_KEYS) {
          expect(keys, `${file} (${name})`).not.toContain(key)
          const documented = text.split('\n').filter((line) => line.startsWith(`# ${key}=`))
          expect(documented, `${file} (${name}): # ${key}=`).toHaveLength(1)
        }
      }
    })

    it(`${name}: .env.example holds no secret; values work without a server`, () => {
      const { example } = envFiles(extra)
      const values = parseEnv(example)
      for (const [key, value] of values)
        if (SECRET.test(key)) expect(value, `${key} must be empty in .env.example`).toBe('')
      expect(example).not.toContain('Typed-Pass-4711')
      expect(values.get('TRUST_PROXY')).toBe('0') // empty would stop the boot
      for (const key of ['DB_UNSAFE_NO_TLS', 'DB_UNSAFE_PRIVILEGED_ROLE', 'REDIS_PREFIX'])
        expect(values.get(key), key).toBe('')
      expect(values.get('DB_MIGRATION_LOCK_TIMEOUT')).toBe('10s')
      expect(values.get('DB_MIGRATION_REPLAY_TIMEOUT')).toBe('10s')
      expect(values.get('REDIS_HOST')).toBe('127.0.0.1')
      expect(values.get('REDIS_PORT')).toBe('6379')
    })
  }
})

describe('the owner role for migrations', () => {
  it('Docker PostgreSQL: migrations use the owner role the init script creates; the app the plain role', () => {
    const project = renderProject(options({ database: 'postgres' }))
    const text = (path: string): string => project.find((file) => file.path === path)?.content ?? ''
    const env = parseEnv(text('.env'))
    const roles = postgresRoles('acme-portal')
    expect(env.get('DB_USERNAME')).toBe(roles.app)
    expect(env.get('DB_MIGRATION_USERNAME')).toBe(roles.owner)
    expect(env.get('DB_MIGRATION_URL')).toBe('')
    expect(env.get('DB_SSLMODE')).toBe('disable') // the local compose network serves no TLS
    // The init script creates exactly these roles, from exactly these keys.
    const compose = text('docker/compose.yaml')
    expect(compose).toMatch(/STRUT_DB_OWNER: \$\{DB_MIGRATION_USERNAME:\?/)
    expect(compose).toMatch(/STRUT_DB_OWNER_PASSWORD: \$\{DB_MIGRATION_PASSWORD:\?/)
    expect(compose).toMatch(/STRUT_DB_APP: \$\{DB_USERNAME:\?/)
    expect(text('docker/initdb/create-roles.sh')).toMatch(
      /ALTER DEFAULT PRIVILEGES FOR ROLE :"owner" IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO :"app"/,
    )
  })

  it('Docker MySQL and your own server: the owner-role keys are empty, with a comment saying why', () => {
    for (const extra of [
      { database: 'mysql' as const },
      { database: 'mysql' as const, docker: false, dbHost: '127.0.0.1' },
      { database: 'postgres' as const, docker: false, dbHost: 'db.example.com' },
    ]) {
      const { env } = envFiles(extra)
      const values = parseEnv(env)
      for (const key of ['DB_MIGRATION_URL', 'DB_MIGRATION_USERNAME', 'DB_MIGRATION_PASSWORD'])
        expect(values.get(key), `${key} ${JSON.stringify(extra)}`).toBe('')
      const lines = env.split('\n')
      const at = lines.findIndex((line) => line.startsWith('DB_MIGRATION_URL='))
      expect(lines[at - 1] ?? '', JSON.stringify(extra)).toMatch(/^#/)
      expect(env).toMatch(/owner role/i)
    }
  })
})
