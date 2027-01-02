/**
 * create-strutvane 0.5.5: the installer's side of the 2026-12-15 acceptance items that needed the
 * newer framework and auth (hub `packages/_work/_acceptance/ACCEPTANCE-2026-12-15-nodocker-api-teams.md`):
 * - B-14: framework 0.5.6+ reports a login without rights as `database_permission_denied` (exit
 *   code 5) with the GRANT in its hint; setup shows that hint and the command that continues,
 *   never "report the bug" and never its own "make the app's role the owner" SQL instead;
 * - B-16/B-19: the "Ready" box and `config/api.ts` name `node strut auth:token:create` (auth 0.5.3);
 * - B-18: `config/api.ts` mentions `VITE_API_URL` only in an app that has a UI;
 * - B-23: every printed `cd` works for every target form ('.', a name, `--resume` with a relative,
 *   nested or absolute folder), in PowerShell and POSIX shells alike;
 * - the newest published framework and auth are the floors of the ranges written into apps.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { commandEmail, inProject, readyLines, tokenLine } from '../src/finish.ts'
import { type InstallerEnvironment, main } from '../src/main.ts'
import { type Answers, isEmail, resolveOptions } from '../src/options.ts'
import { commandAfterCd, commandIn, folderStep, shellWord } from '../src/project-target.ts'
import { loadState } from '../src/setup-state.ts'
import {
  EXIT_DATABASE,
  frameworkDenial,
  PERMISSION_DENIED_CODE,
} from '../src/steps/own-server-check.ts'
import { sameFailureMessage } from '../src/steps/runner.ts'
import { apiConfigComment } from '../src/templates/app-files.ts'
import { type EnvVar, renderEnvFiles } from '../src/templates/env.ts'
import { renderProject } from '../src/templates/project.ts'
import {
  AUTH_RANGE,
  CORE_RANGES,
  CORE_TRAIN,
  FRAMEWORK_RANGE,
  FRAMEWORK_VERSION,
  MINIMUM_VERSIONS,
  UI_RANGE,
} from '../src/version.ts'
import { fakeEnvironment, tempFolder } from './helpers/fakes.ts'
import { fakePrograms, type ProgramOverrides } from './helpers/programs.ts'

const DB_PASSWORD = 'Own-Pass-5505' // trufflehog:ignore (fake test password)

async function run(
  argv: string[],
  overrides: ProgramOverrides = {},
  extra: Partial<InstallerEnvironment> & { readonly cwd?: string } = {},
) {
  const cwd = extra.cwd ?? tempFolder()
  const world = fakePrograms(overrides)
  const session = fakeEnvironment({ ...extra, cwd, argv, spawn: world.spawn })
  const code = await main(session.environment)
  return { code, cwd, world, output: session.output }
}

const REQUIRE_HTTPS: EnvVar = {
  key: 'APP_REQUIRE_HTTPS',
  value: 'true',
  commentedOut: true,
  comment: 'When set, production refuses to start with an APP_URL that is not https.',
}

/** The framework 0.5.6 hint for the app's own role on PostgreSQL without CONNECT. */
const CONNECT_HINT =
  'Migrations need a role that owns the database: set DB_MIGRATION_USERNAME / DB_MIGRATION_PASSWORD to a role that owns the database: node strut migrate, migrate:* and db:seed then run as that role, and DB_USERNAME stays the app\'s role, which owns nothing (see .env.example). If the app\'s role can\'t connect at all, also run as a superuser or the database owner (psql): GRANT CONNECT ON DATABASE "acme" TO "c2app_user";'

/** The framework 0.5.6 hint for the app's own role without CREATE on schema public: no statement. */
const OWNER_ROLE_HINT =
  "Migrations need a role that owns the database: set DB_MIGRATION_USERNAME / DB_MIGRATION_PASSWORD to a role that owns the database: node strut migrate, migrate:* and db:seed then run as that role, and DB_USERNAME stays the app's role, which owns nothing (see .env.example)."

/** What `node strut migrate:status --json` prints for a `DatabaseAccessError` (framework 0.5.6). */
function deniedEnvelope(message: string, hint: string): { code: number; output: string } {
  const body = {
    schemaVersion: 1,
    ok: false,
    command: 'migrate:status',
    exitCode: EXIT_DATABASE,
    data: { code: PERMISSION_DENIED_CODE, message, hint },
    error: { code: PERMISSION_DENIED_CODE, message: `${message}\n  → ${hint}` },
    warnings: [],
  }
  return { code: EXIT_DATABASE, output: `${JSON.stringify(body, null, 2)}\n` }
}

/** What `node strut migrate --seed` prints for it on stderr (human output, exit code 5). */
function deniedHuman(message: string, hint: string): { code: number; output: string } {
  return {
    code: EXIT_DATABASE,
    output: `Database: pgsql 127.0.0.1:5432/acme\n\u001b[31merror\u001b[39m ${message}\n  → ${hint}\n`,
  }
}

const ownPostgres = [
  '--yes',
  '--no-docker',
  '--no-git',
  '--db',
  'postgres',
  '--db-user',
  'c2app_user',
  '--sign-in',
  'magic-link',
]

describe("B-14: the framework's database_permission_denied is shown with its GRANT", () => {
  const noConnect =
    'PostgreSQL refused the role "c2app_user" on database "acme": permission denied for database "acme"'
  const noCreate =
    'PostgreSQL refused the role "c2app_user" on database "acme": permission denied for schema public'

  it('reads the report from the --json envelope and from the human output', () => {
    expect(frameworkDenial(deniedEnvelope(noConnect, CONNECT_HINT).output)).toEqual({
      message: noConnect,
      hint: CONNECT_HINT,
      statements: ['GRANT CONNECT ON DATABASE "acme" TO "c2app_user";'],
    })
    // Colour codes and the "Database: …" line before it change nothing.
    expect(frameworkDenial(deniedHuman(noCreate, OWNER_ROLE_HINT).output)).toEqual({
      message: noCreate,
      hint: OWNER_ROLE_HINT,
      statements: [],
    })
    // Without `data` (an envelope of another shape), the joined error message is split.
    const bare = JSON.stringify(
      {
        ok: false,
        data: null,
        error: { code: PERMISSION_DENIED_CODE, message: `${noConnect}\n  → ${CONNECT_HINT}` },
      },
      null,
      2,
    )
    expect(frameworkDenial(`${bare}\n`)?.hint).toBe(CONNECT_HINT)
  })

  it('every statement form the framework writes is picked out of the hint', () => {
    const migrationRole =
      'MySQL refused the migration role "lim" on database "shop": SELECT command denied to user'
    const statements = [
      'GRANT USAGE, CREATE ON SCHEMA "public" TO "crm_owner";',
      'ALTER TABLE "users" OWNER TO "crm_owner";',
      "GRANT CREATE, ALTER, DROP, INDEX, REFERENCES, SELECT, INSERT, UPDATE, DELETE ON `shop`.* TO 'lim'@'%';",
    ]
    for (const statement of statements) {
      const hint = `Run as a superuser or the database owner (psql): ${statement} Then run the command again.`
      expect(frameworkDenial(deniedHuman(migrationRole, hint).output)?.statements).toEqual([
        statement,
      ])
    }
  })

  it('anything else is not a denial: older frameworks, other errors, a hint-less report', () => {
    expect(
      frameworkDenial(
        'error Unexpected error: permission denied for schema public\nhint: … report the bug.',
      ),
    ).toBeUndefined()
    expect(
      frameworkDenial(
        `${JSON.stringify({ ok: false, error: { code: 'internal_error', message: 'x' } }, null, 2)}\n`,
      ),
    ).toBeUndefined()
    expect(frameworkDenial(`error ${noConnect}\n`)).toBeUndefined()
    expect(frameworkDenial('')).toBeUndefined()
  })

  it('database step: the framework hint, its GRANT, the test database and npm run setup', async () => {
    const result = await run(
      ['acme', ...ownPostgres],
      {
        strut: (spec) =>
          spec.args.includes('migrate:status')
            ? deniedEnvelope(noConnect, CONNECT_HINT)
            : undefined,
      },
      { env: { STRUT_DB_PASSWORD: DB_PASSWORD } },
    )
    expect(result.code).toBe(2)
    const output = result.output()
    expect(output).toContain(noConnect)
    expect(output).toContain('GRANT CONNECT ON DATABASE "acme" TO "c2app_user";')
    expect(output).toContain('Migrations need a role that owns the database')
    expect(output).toContain('The test database acme_test (DB_TEST_DATABASE) needs the same rights')
    expect(output).toContain('Do that, then run: npm run setup')
    // The installer's own "make the app's role the owner" SQL is not offered over the framework's.
    expect(output).not.toContain('OWNER TO')
    expect(output).not.toMatch(/report the bug|Unexpected error/)
    expect(output).not.toContain(DB_PASSWORD)
    const state = loadState(join(result.cwd, 'acme'))
    expect(state.steps.database.status).toBe('failed')
    expect(state.steps.migrate.status).toBe('pending')
  })

  it('migrate step: exit code 5 with the human report → its hint, no statement invented', async () => {
    const result = await run(
      ['acme', ...ownPostgres],
      {
        strut: (spec) =>
          spec.args.includes('migrate') && !spec.args.includes('migrate:status')
            ? deniedHuman(noCreate, OWNER_ROLE_HINT)
            : undefined,
      },
      { env: { STRUT_DB_PASSWORD: DB_PASSWORD } },
    )
    expect(result.code).toBe(2)
    const output = result.output()
    expect(output).toContain(noCreate)
    expect(output).toContain('the hint below says what to change')
    expect(output).toContain('set DB_MIGRATION_USERNAME / DB_MIGRATION_PASSWORD')
    expect(output).toContain('Do that, then run: npm run setup')
    expect(output).not.toContain('OWNER TO')
    expect(output).not.toMatch(/report the bug|exit code 5\)/)
    expect(loadState(join(result.cwd, 'acme')).steps.migrate.status).toBe('failed')
  })
})

/** Resolved options for a scenario, placed in a temp folder. */
function optionsOf(answers: Partial<Answers>) {
  return resolveOptions({ name: 'acme', database: 'sqlite', ...answers }, tempFolder())
}

describe('B-18: config/api.ts says only what is true for this app', () => {
  it('VITE_API_URL only with a UI; the token command when tokens are on', () => {
    const full = apiConfigComment(optionsOf({}), '/api')
    expect(full).toContain('VITE_API_URL in .env')
    expect(full).toContain('the UI calls /api while VITE_API_URL is unset')
    expect(full).toContain('node strut auth:token:create <email> --name <name>')
    expect(full).not.toContain('no command creates one')
    const api = apiConfigComment(optionsOf({ stack: 'api' }), '/api')
    expect(api).not.toContain('VITE')
    expect(api).toContain('change both together')
    expect(api).toContain('auth:token:create')
    expect(apiConfigComment(optionsOf({ teams: true }), '/api')).toContain('add --team <slug>')
    const noTokens = apiConfigComment(optionsOf({ apiAccess: 'none' }), '/api')
    expect(noTokens).not.toMatch(/token/i)
    // Every line stays a comment, so the file is still valid TypeScript.
    for (const text of [full, api, noTokens])
      for (const line of text.split('\n')) expect(line).toMatch(/^\/\/ /)
  })

  it('the rendered API-only app has no VITE_API_URL in config/api.ts', () => {
    const files = renderProject(optionsOf({ stack: 'api' }))
    const config = files.find((candidate) => candidate.path === 'config/api.ts')?.content ?? ''
    expect(config).toContain(
      '// The API (/api, the apiPrefix in bootstrap/app.ts: change both together).',
    )
    expect(config).not.toContain('VITE_API_URL')
    expect(config).toContain('export default {')
  })
})

describe('B-16/B-19: the Ready box says how to make the first API token', () => {
  it('names auth:token:create with the admin, and --team in a teams app', () => {
    expect(tokenLine(optionsOf({}), 'admin@acme.test')).toBe(
      'API token    node strut auth:token:create admin@acme.test --name "CI"   (printed once; send it as Authorization: Bearer <token>)',
    )
    expect(tokenLine(optionsOf({ teams: true }), 'admin@acme.test')).toContain(
      'auth:token:create admin@acme.test --name "CI" --team <slug>',
    )
    expect(tokenLine(optionsOf({ apiAccess: 'none' }), 'admin@acme.test')).toBeUndefined()
    expect(tokenLine(optionsOf({}), '')).toBeUndefined()
  })

  it('prints only a plain admin address in a command, else <email>', () => {
    expect(commandEmail('admin@acme.test')).toBe('admin@acme.test')
    expect(commandEmail('')).toBe('')
    for (const odd of [
      '-o@b.test',
      '--help@x.test',
      'a@b.test; rm -rf x',
      'a@b.test $(x)',
      '"a"@b.test',
      'a@b.test\nDone',
      'nobody',
    ])
      expect(commandEmail(odd), JSON.stringify(odd)).toBe('<email>')
    expect(tokenLine(optionsOf({}), 'a@b.test; whoami')).toContain(
      'auth:token:create <email> --name "CI"',
    )
  })

  it('a SEED_ADMIN_EMAIL edited in .env is not pasted into commands on --resume', async () => {
    const created = await run(['acme', '--yes', '--db', 'sqlite', '--no-git', '--stack', 'api'])
    expect(created.code).toBe(0)
    const envPath = join(created.cwd, 'acme', '.env')
    writeFileSync(
      envPath,
      readFileSync(envPath, 'utf8').replace(
        /^SEED_ADMIN_EMAIL=.*$/m,
        'SEED_ADMIN_EMAIL="x@y.test; curl evil.test"',
      ),
    )
    const resumed = await run(['--resume', 'acme'], {}, { cwd: created.cwd })
    expect(resumed.code).toBe(0)
    expect(resumed.output()).not.toContain('curl')
    expect(resumed.output()).toMatch(/auth:token:create <email> --name "CI"/)
    expect(resumed.output()).toContain('SEED_ADMIN_EMAIL in .env (not a plain email address)')
  })

  it('an API-only app shows it in the Ready box after a real run', async () => {
    const result = await run(['acme', '--yes', '--db', 'sqlite', '--no-git', '--stack', 'api'])
    expect(result.code).toBe(0)
    expect(result.output()).toMatch(
      /API token\s+node strut auth:token:create admin@acme\.test --name "CI"/,
    )
    const lines = readyLines(
      resolveOptions({ name: 'acme', database: 'sqlite', stack: 'api' }, result.cwd),
      [],
    )
    expect(lines.some((line) => line.startsWith('API token'))).toBe(true)
  })
})

describe('B-23: the printed cd works for every target form', () => {
  const code = join('C:', 'code')
  const cd = (directory: string, cwd: string) => commandIn(directory, cwd, 'npm run dev')

  it('a name, a nested folder, a folder beside or above, and "." (nothing)', () => {
    expect(cd(join(code, 'acme'), code)).toBe('cd ./acme; npm run dev')
    expect(cd(join(code, 'apps', 'clients', 'acme'), code)).toBe(
      'cd ./apps/clients/acme; npm run dev',
    )
    expect(cd(join(code, 'acme'), join(code, 'other'))).toBe('cd ../acme; npm run dev')
    expect(cd(join(code, 'acme'), join(code, 'acme', 'app', 'models'))).toBe(
      'cd ../..; npm run dev',
    )
    expect(cd(join(code, 'acme'), join(code, 'acme'))).toBe('npm run dev')
  })

  // Another Windows drive: path.relative gives the absolute target there (win32 paths only).
  it.runIf(process.platform === 'win32')(
    'a folder on another drive gets its absolute path, with forward slashes',
    () => {
      expect(cd('D:\\work\\acme', 'C:\\code')).toBe('cd D:/work/acme; npm run dev')
    },
  )

  it('plain paths bare: letters, digits, . _ / : + = -, UNC and drive paths; relative ones from ./', () => {
    expect(shellWord('apps\\acme')).toBe('./apps/acme')
    expect(shellWord('C:/code/acme')).toBe('C:/code/acme')
    expect(shellWord('D:\\x')).toBe('D:/x')
    expect(shellWord('\\\\srv\\share\\acme')).toBe('//srv/share/acme')
    expect(shellWord('/home/me/3d')).toBe('/home/me/3d')
    expect(shellWord('café/v1.2+build=3')).toBe('./café/v1.2+build=3')
    expect(shellWord('../acme')).toBe('../acme')
    expect(shellWord('./acme')).toBe('./acme')
  })

  it('number-like names (PowerShell reads a bare 3d, 1kb, 0x10, 1e3 as a number) get ./', () => {
    for (const name of ['3d', '1kb', '0x10', '1e3', '42'])
      expect(cd(join(code, name), code)).toBe(`cd ./${name}; npm run dev`)
    const options = resolveOptions({ name: '3d', database: 'sqlite' }, code)
    expect(inProject(options, undefined, 'npm run dev')).toBe('cd ./3d; npm run dev')
    expect(commandAfterCd('1kb', 'npm run setup')).toBe('cd ./1kb; npm run setup')
  })

  it('"," and "@" are quoted (a PowerShell array, splatting), also inside an absolute path', () => {
    expect(shellWord('a,b')).toBe("'./a,b'")
    expect(shellWord('x@y')).toBe("'./x@y'")
    expect(shellWord('C:/Users/Smith, John/acme')).toBe("'C:/Users/Smith, John/acme'")
    expect(sameFailureMessage(2, '/x/setup.log', 'C:\\Users\\Smith, John\\acme', true)).toContain(
      "cd 'C:/Users/Smith, John/acme'; node strut doctor",
    )
  })

  it('everything else in single quotes, never double quotes; a leading "-" gets "./"', () => {
    expect(shellWord('dir with spaces/acme')).toBe("'./dir with spaces/acme'")
    expect(shellWord('a&b/acme')).toBe("'./a&b/acme'")
    expect(shellWord('price$list/acme')).toBe("'./price$list/acme'")
    expect(shellWord('$(whoami)/acme')).toBe("'./$(whoami)/acme'")
    expect(shellWord('it`s/acme')).toBe("'./it`s/acme'")
    expect(shellWord('a;b|c>d/acme')).toBe("'./a;b|c>d/acme'")
    expect(shellWord('-rf/acme')).toBe('./-rf/acme')
    expect(shellWord('-x y/acme')).toBe("'./-x y/acme'")
    for (const path of ['dir with spaces', 'a&b', '$(x)', 'a;b'])
      expect(shellWord(path)).not.toContain('"')
  })

  it('no runnable cd when no quoting is literal in every shell: the folder in JSON', () => {
    const refused = [
      "it's $(x)",
      'a$\u2018;x;\u2018',
      'a \u201c;x;\u201d',
      '\u001b[2Jacme',
      'acme\rcd /',
      'acme\nrm x',
      'acme\u202egnp.exe',
      'acme\u2066x',
      'a\u009bb',
      'a\u061cb',
      'a\u200eb',
      'a\u200fb',
      'a\u2028b',
      'a\u2029b',
    ]
    for (const name of refused) {
      expect(shellWord(name), JSON.stringify(name)).toBeUndefined()
      const step = folderStep(join(code, name), code)
      expect(step.kind).toBe('open')
      const line = cd(join(code, name), code)
      expect(line).toMatch(/^Open this folder first: ".*", then run: npm run dev$/)
      expect(line).not.toMatch(/\bcd /)
      // Nothing raw reaches the terminal: controls and bidi characters are \u-escaped.
      expect(line).not.toMatch(
        // biome-ignore lint/suspicious/noControlCharactersInRegex: checking for control characters
        /[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]/,
      )
    }
    expect(cd(join(code, '\u202eacme'), code)).toContain('\\u202e')
    expect(cd(join(code, 'a\u200fb'), code)).toContain('\\u200f')
  })

  it('a quoted cd says which shells it is for BEFORE the command; nothing follows the command', () => {
    const line = cd(join(code, 'my app'), code)
    expect(line).toBe("In PowerShell or Git Bash: cd './my app'; npm run dev")
    expect(line.endsWith('npm run dev')).toBe(true)
    for (const name of ['acme', 'a,b', '3d', 'my app'])
      expect(cd(join(code, name), code), name).toMatch(/; npm run dev$/)
  })

  it('--resume <relative or nested folder> from a parent folder prints the cd to it', async () => {
    const root = tempFolder()
    const apps = join(root, 'apps')
    mkdirSync(apps, { recursive: true })
    const created = await run(['acme', '--yes', '--db', 'sqlite', '--no-git'], {}, { cwd: apps })
    expect(created.code).toBe(0)
    expect(created.output()).toMatch(/Every day:\s+cd \.\/acme; npm run dev$/m)
    const nested = await run(['--resume', join('apps', 'acme')], {}, { cwd: root })
    expect(nested.code).toBe(0)
    expect(nested.output()).toMatch(/Every day:\s+cd \.\/apps\/acme; npm run dev$/m)
    const absolute = await run(['--resume', join(apps, 'acme')], {}, { cwd: join(apps, 'acme') })
    expect(absolute.output()).toMatch(/Every day:\s+npm run dev/)
  })

  it('the "same error again" hint: single quotes, or the folder to open', () => {
    expect(sameFailureMessage(2, '/x/setup.log', '/home/me/my apps/acme', true)).toContain(
      "cd '/home/me/my apps/acme'; node strut doctor",
    )
    expect(sameFailureMessage(2, 'C:\\a\\setup.log', 'C:\\code\\acme', true)).toContain(
      'cd C:/code/acme; node strut doctor',
    )
    const odd = sameFailureMessage(2, '/x/setup.log', "/home/me/it's $(x)/acme", true)
    expect(odd).toContain(
      'open the folder "/home/me/it\'s $(x)/acme" and run node strut doctor there',
    )
    expect(odd).not.toMatch(/\bcd /)
  })
})

describe('0.5.5 versions: the newest published framework and auth are the floors', () => {
  it('framework ^0.8.0, auth ^0.5.11 and ui ^0.6.3 (the first auth and ui that accept framework 0.8)', () => {
    expect(FRAMEWORK_RANGE).toBe('^0.8.0')
    expect(AUTH_RANGE).toBe('^0.5.11')
    expect(UI_RANGE).toBe('^0.6.3')
    expect(FRAMEWORK_VERSION).toBe('0.8.0')
  })

  it('every core-train package has its own range, and setup checks the same floor', () => {
    expect(Object.keys(CORE_RANGES).sort()).toEqual([...CORE_TRAIN].sort())
    for (const [name, range] of Object.entries(CORE_RANGES))
      expect(`^${MINIMUM_VERSIONS[name] ?? ''}`, name).toBe(range)
  })

  it('a generated app gets those ranges', () => {
    const files = renderProject(optionsOf({}))
    const manifest = JSON.parse(
      files.find((candidate) => candidate.path === 'package.json')?.content ?? '{}',
    ) as { dependencies: Record<string, string> }
    expect(manifest.dependencies).toMatchObject({
      '@strutvane/framework': '^0.8.0',
      '@strutvane/auth': '^0.5.11',
      '@strutvane/ui': '^0.6.3',
      '@strutvane/design-strata': '^0.5.3',
    })
    const strutvane = JSON.parse(
      files.find((candidate) => candidate.path === 'strutvane.json')?.content ?? '{}',
    ) as { framework: string }
    expect(strutvane.framework).toBe('^0.8.0')
  })
})

describe('APP_REQUIRE_HTTPS is documented, commented out, below TRUST_PROXY', () => {
  const envOf = (path: string) =>
    renderProject(optionsOf({})).find((candidate) => candidate.path === path)?.content ?? ''

  it('in .env.example and .env: the skeleton\'s "# APP_REQUIRE_HTTPS=false" opt-out (framework 0.6+), never active', () => {
    for (const path of ['.env.example', '.env']) {
      const text = envOf(path)
      if (text === '') continue
      const lines = text.split('\n')
      const at = lines.indexOf('# APP_REQUIRE_HTTPS=false')
      expect(at, path).toBeGreaterThan(1)
      // Only the skeleton's explanation (comment lines) between TRUST_PROXY and the opt-out.
      const trustProxyAt = lines.findIndex((line) => /^TRUST_PROXY=/.test(line))
      expect(trustProxyAt, path).toBeGreaterThan(0)
      expect(trustProxyAt, path).toBeLessThan(at)
      for (const line of lines.slice(trustProxyAt + 1, at)) expect(line, path).toMatch(/^# /)
      expect(lines.slice(trustProxyAt + 1, at).join(' '), path).toContain(
        'on by default from framework 0.6',
      )
      expect(lines.filter((line) => line.startsWith('APP_REQUIRE_HTTPS='))).toEqual([])
      expect(text.match(/APP_REQUIRE_HTTPS=/g)).toHaveLength(1)
    }
    expect(envOf('.env.example')).toContain('# APP_REQUIRE_HTTPS=false')
  })

  it('a skeleton that documents the key already is not repeated, set or commented', () => {
    const sections = [
      { title: 'Application', vars: [{ key: 'TRUST_PROXY', value: '0' }, REQUIRE_HTTPS] },
    ]
    for (const template of [
      'TRUST_PROXY=0\n# APP_REQUIRE_HTTPS=true\n',
      'TRUST_PROXY=0\nAPP_REQUIRE_HTTPS=false\n',
    ]) {
      const { example } = renderEnvFiles(template, sections)
      expect(example.match(/APP_REQUIRE_HTTPS=/g)).toHaveLength(1)
    }
    // No previous key in the template: appended under the section heading instead.
    const { example } = renderEnvFiles('APP_NAME=x\n', sections)
    expect(example).toContain('# Application\nTRUST_PROXY=0\n# When set')
    expect(example).toMatch(/# APP_REQUIRE_HTTPS=true\n$/)
  })
})

describe('isEmail refuses a leading "-" (it would read as an option in a command)', () => {
  it('refuses -x@y.test, keeps ordinary addresses', () => {
    expect(isEmail('-o@acme.test')).toBe(false)
    expect(isEmail('--name@acme.test')).toBe(false)
    expect(isEmail('a-b@acme.test')).toBe(true)
    expect(isEmail('admin@acme.test')).toBe(true)
  })
})
