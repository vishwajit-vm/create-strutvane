/**
 * Regressions from the 2026-12-15 acceptance run (no Docker, API-only, CI flags; hub
 * `packages/_work/_acceptance/ACCEPTANCE-2026-12-15-nodocker-api-teams.md`), one block per
 * defect, each covering its whole class:
 * - B-14: a login that connects but has no rights gets the SQL that grants them, in the database
 *   step and in the migrate step, never "Unexpected error … report the bug";
 * - B-15: no "choose Retry" without a terminal; the row-level-security warning only when the role
 *   really bypasses it; the repeat command follows `.env`;
 * - B-21: conflicting repeated flags are refused; a bad name is said once, with a fixed one;
 * - B-22: `npm create strutvane .` in an empty folder (or one holding only `.git`);
 * - B-23 (installer side): the `cd` in the summaries is relative to where the user is.
 * B-20 (`--sign-in none` refused) is in questions.test.ts and generated-files.test.ts.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseCommandLine } from '../src/args.ts'
import { parseEnv } from '../src/env-file.ts'
import { equivalentCommand, inProject, readyLines, withCurrentConnection } from '../src/finish.ts'
import { type InstallerEnvironment, main } from '../src/main.ts'
import { resolveOptions } from '../src/options.ts'
import { commandIn, isCurrentFolder, projectTarget } from '../src/project-target.ts'
import { loadState } from '../src/setup-state.ts'
import { migrationLogin, RLS_ROLE_HEDGE } from '../src/steps/database-rights.ts'
import { connectionProblem, grantSql } from '../src/steps/own-server-check.ts'
import { retryHint } from '../src/steps/types.ts'
import { suggestProjectName } from '../src/validate-name.ts'
import { writeProjectFiles } from '../src/write-files.ts'
import { CUSTOM_ANSWERS, fakeEnvironment, scriptedPrompter, tempFolder } from './helpers/fakes.ts'
import { fakePrograms, type ProgramOverrides, statusEnvelope } from './helpers/programs.ts'

const DB_PASSWORD = 'Own-Pass-4711' // trufflehog:ignore (fake test password)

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

/** What `node strut security:check --json` prints, with one `database-role:default` finding. */
function securityEnvelope(status: 'pass' | 'warn', detail: string) {
  const body = {
    schemaVersion: 1,
    ok: true,
    command: 'security:check',
    exitCode: 0,
    data: {
      passed: true,
      findings: [
        { check: 'config', status: 'pass', detail: 'loaded' },
        { check: 'database-role:default', status, detail },
      ],
    },
    warnings: [],
  }
  return { code: 0, output: `${JSON.stringify(body, null, 2)}\n` }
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

describe('B-14: a login without rights gets the GRANT, never "report the bug"', () => {
  it('classifies PostgreSQL 42501 and MySQL 1142 as missing rights', () => {
    expect(connectionProblem('Unexpected error: permission denied for database "c2app"')).toEqual({
      kind: 'permission-denied',
      what: 'database "c2app"',
    })
    expect(
      connectionProblem(
        'error Unexpected error: permission denied for schema public\nhint: … report the bug.',
      ),
    ).toEqual({ kind: 'permission-denied', what: 'schema public' })
    expect(
      connectionProblem(
        "Unexpected error: CREATE command denied to user 'lim'@'localhost' for table 'migrations'",
      ),
    ).toEqual({
      kind: 'permission-denied',
      what: 'CREATE on table migrations',
      account: "'lim'@'localhost'",
    })
    // The existing kinds keep their meaning.
    expect(connectionProblem('database "x" does not exist').kind).toBe('database-missing')
    expect(connectionProblem('password authentication failed for user "x"').kind).toBe(
      'login-refused',
    )
  })

  it('grant SQL: database owner on PostgreSQL, GRANT ALL on MySQL; identifiers quoted', () => {
    expect(grantSql('postgres', ['c2app', 'c2app_test', 'c2app'], 'c2app_user')).toEqual([
      'ALTER DATABASE "c2app" OWNER TO "c2app_user";',
      'ALTER DATABASE "c2app_test" OWNER TO "c2app_user";',
    ])
    expect(grantSql('postgres', ['we"ird'], 'u"x')).toEqual([
      'ALTER DATABASE "we""ird" OWNER TO "u""x";',
    ])
    expect(grantSql('mysql', ['shop', ''], 'lim')).toEqual([
      "GRANT ALL PRIVILEGES ON `shop`.* TO 'lim'@'%';",
    ])
    expect(grantSql('mysql', ['shop'], 'lim', "'lim'@'localhost'")).toEqual([
      "GRANT ALL PRIVILEGES ON `shop`.* TO 'lim'@'localhost';",
    ])
  })

  it('the migrations login is DB_MIGRATION_USERNAME when set, else DB_USERNAME', () => {
    expect(migrationLogin(new Map([['DB_USERNAME', 'app']]))).toBe('app')
    expect(
      migrationLogin(
        new Map([
          ['DB_USERNAME', 'app'],
          ['DB_MIGRATION_USERNAME', 'owner'],
        ]),
      ),
    ).toBe('owner')
  })

  it('database step: no CONNECT → the owner SQL for both databases, exit 2, migrate waits', async () => {
    const result = await run(
      ['acme', ...ownPostgres],
      {
        strut: (spec) =>
          spec.args.includes('migrate:status')
            ? statusEnvelope({ error: 'permission denied for database "acme"' })
            : undefined,
      },
      { env: { STRUT_DB_PASSWORD: DB_PASSWORD } },
    )
    expect(result.code).toBe(2)
    const output = result.output()
    expect(output).toContain('user "c2app_user" can sign in, but may not use database "acme"')
    expect(output).toContain('ALTER DATABASE "acme" OWNER TO "c2app_user";')
    expect(output).toContain('ALTER DATABASE "acme_test" OWNER TO "c2app_user";')
    expect(output).toContain('DB_MIGRATION_USERNAME')
    expect(output).not.toMatch(/report the bug|Unexpected error/)
    expect(output).not.toContain(DB_PASSWORD)
    const state = loadState(join(result.cwd, 'acme'))
    expect(state.steps.database.status).toBe('failed')
    expect(state.steps.migrate.status).toBe('pending')
  })

  it('migrate step: no CREATE on schema public (PostgreSQL 15+) → the same SQL, not a bug report', async () => {
    const result = await run(
      ['acme', ...ownPostgres],
      {
        strut: (spec) =>
          spec.args.includes('migrate') && !spec.args.includes('migrate:status')
            ? {
                code: 1,
                output:
                  'error Unexpected error: permission denied for schema public\nhint: Run again with --verbose for the stack trace, and report the bug.\n',
              }
            : undefined,
      },
      { env: { STRUT_DB_PASSWORD: DB_PASSWORD } },
    )
    expect(result.code).toBe(2)
    expect(result.output()).toContain('may not use schema public')
    expect(result.output()).toContain('ALTER DATABASE "acme" OWNER TO "c2app_user";')
    expect(loadState(join(result.cwd, 'acme')).steps.migrate.status).toBe('failed')
  })

  it('MySQL: CREATE denied → GRANT ALL on each database to the account the server named', async () => {
    const result = await run(
      ['acme', '--yes', '--no-docker', '--no-git', '--db-user', 'lim'],
      {
        strut: (spec) =>
          spec.args.includes('migrate') && !spec.args.includes('migrate:status')
            ? {
                code: 1,
                output:
                  "error Unexpected error: CREATE command denied to user 'lim'@'localhost' for table 'users'\n",
              }
            : undefined,
      },
      { env: { STRUT_DB_PASSWORD: DB_PASSWORD } },
    )
    expect(result.code).toBe(2)
    expect(result.output()).toContain("GRANT ALL PRIVILEGES ON `acme`.* TO 'lim'@'localhost';")
    expect(result.output()).toContain("GRANT ALL PRIVILEGES ON `acme_test`.* TO 'lim'@'localhost';")
    expect(result.output()).not.toContain('DB_MIGRATION_USERNAME / DB_MIGRATION_PASSWORD to an')
  })
})

describe('B-15: own-server messages', () => {
  it('without a terminal there is no Retry to choose: the hint names npm run setup', async () => {
    expect(retryHint({}, 'Run it')).toBe('Run it, then run: npm run setup')
    expect(retryHint({ prompter: scriptedPrompter({}).prompter }, 'Run it')).toBe(
      'Run it, then choose Retry. Later: npm run setup.',
    )
    const result = await run(['acme', '--yes', '--no-docker', '--no-git'], {
      strut: (spec) =>
        spec.args.includes('migrate:status')
          ? statusEnvelope({ error: "Unknown database 'acme'" })
          : undefined,
    })
    expect(result.code).toBe(2)
    expect(result.output()).toContain('Run it, then run: npm run setup')
    expect(result.output()).not.toMatch(/choose Retry/)
  })

  it('teams on PostgreSQL: no warning for a plain role, the framework finding for a superuser', async () => {
    const plain = await run(
      ['acme', ...ownPostgres, '--teams'],
      {
        strut: (spec) =>
          spec.args.includes('security:check')
            ? securityEnvelope(
                'pass',
                '"c2app_user" is not a superuser, has no BYPASSRLS and owns no tenant table',
              )
            : undefined,
      },
      { env: { STRUT_DB_PASSWORD: DB_PASSWORD } },
    )
    expect(plain.code).toBe(0)
    expect(plain.output()).not.toMatch(/row-level security/i)
    const check = plain.world.calls.find((call) => call.args.includes('security:check'))
    expect(check?.args).toEqual(['strut.js', 'security:check', '--json'])
    expect(check?.redact).toEqual(expect.arrayContaining([DB_PASSWORD]))

    const superuser = await run(
      ['acme', ...ownPostgres, '--teams'],
      {
        strut: (spec) =>
          spec.args.includes('security:check')
            ? securityEnvelope('warn', '"c2app_user" is a superuser. Use a plain role.')
            : undefined,
      },
      { env: { STRUT_DB_PASSWORD: DB_PASSWORD } },
    )
    expect(superuser.output()).toContain(
      'PostgreSQL row-level security does NOT protect this app\'s data: "c2app_user" is a superuser.',
    )

    // The check could not tell (an older framework, a crash): the hedged note, never silence.
    const unknown = await run(
      ['acme', ...ownPostgres, '--teams'],
      {
        strut: (spec) =>
          spec.args.includes('security:check') ? { code: 1, output: 'boom' } : undefined,
      },
      { env: { STRUT_DB_PASSWORD: DB_PASSWORD } },
    )
    expect(unknown.output()).toContain(RLS_ROLE_HEDGE)
  })

  it('the repeat command follows the connection .env has now, not the first answers', () => {
    const options = resolveOptions(
      { name: 'c2', database: 'postgres', docker: false, dbUser: 'postgres', dbPort: 5432 },
      '/code',
    )
    const env = new Map([
      ['DB_USERNAME', 'c2app_user'],
      ['DB_PORT', '55433'],
      ['DB_HOST', ''],
    ])
    const command = equivalentCommand(withCurrentConnection(options, env))
    expect(command).toContain('--db-user c2app_user')
    expect(command).toContain('--db-port 55433')
    expect(command).toContain('--db-host 127.0.0.1') // empty in .env: the answer stays
    // Values .env cannot mean (a bad port, quotes) keep the answer.
    const odd = withCurrentConnection(
      options,
      new Map([
        ['DB_PORT', '99999'],
        ['DB_USERNAME', "x'y"],
      ]),
    )
    expect(odd.connection?.port).toBe(5432)
    expect(odd.connection?.username).toBe('postgres')
    // Docker and SQLite projects have no connection answers: unchanged.
    const sqlite = resolveOptions({ name: 'c3', database: 'sqlite' }, '/code')
    expect(withCurrentConnection(sqlite, env)).toBe(sqlite)
  })
})

describe('B-21: flags and names', () => {
  it('a single-value flag given twice with different values is refused; the same value is fine', () => {
    expect(() => parseCommandLine(['x', '--db', 'sqlite', '--db', 'postgres'])).toThrow(
      /--db was given more than once \("sqlite" and "postgres"\): keep one/,
    )
    expect(() => parseCommandLine(['x', '--docker', '--no-docker'])).toThrow(
      /--docker and --no-docker were both given: keep one/,
    )
    expect(parseCommandLine(['x', '--db', 'sqlite', '--db=sqlite']).answers.database).toBe('sqlite')
    expect(parseCommandLine(['x', '-y', '--yes']).yes).toBe(true)
  })

  it('a bad name is said once, with a fixed name, and no derived admin-address error', async () => {
    const result = await run(['My App', '--yes', '--db', 'sqlite'])
    expect(result.code).toBe(1)
    const output = result.output()
    expect(output).toContain('The project name "My App" cannot be used:')
    expect(output).toContain(
      'Use "my-app" instead, for example: npm create strutvane@latest my-app',
    )
    expect(output).not.toMatch(/not a valid email|do not work together/)
    expect(existsSync(join(result.cwd, 'My App'))).toBe(false)
  })

  it('suggests a valid name when one can be made', () => {
    expect(suggestProjectName('MyApp')).toBe('myapp')
    expect(suggestProjectName('My App')).toBe('my-app')
    expect(suggestProjectName('café')).toBe('cafe')
    expect(suggestProjectName('.hidden.')).toBe('hidden')
    expect(suggestProjectName('con')).toBeUndefined()
    expect(suggestProjectName('ok')).toBeUndefined()
  })
})

describe('B-22: create in the current folder with "."', () => {
  function folder(name: string): string {
    const directory = join(tempFolder(), name)
    mkdirSync(directory)
    return directory
  }

  it('recognises ".", "./" and ".\\" and places the project in the folder itself', () => {
    expect(['.', './', '.\\', ' . '].every(isCurrentFolder)).toBe(true)
    expect(isCurrentFolder('..')).toBe(false)
    expect(isCurrentFolder('.app')).toBe(false)
    expect(projectTarget('.', join('C:', 'code', 'shop'))).toEqual({
      name: 'shop',
      parent: join('C:', 'code'),
      here: true,
    })
  })

  it('an empty folder: the project is written there, named after it, and the summary has no cd', async () => {
    const here = folder('shop')
    const result = await run(['.', '--yes', '--db', 'sqlite', '--no-git'], {}, { cwd: here })
    expect(result.code).toBe(0)
    expect(JSON.parse(readFileSync(join(here, 'package.json'), 'utf8')).name).toBe('shop')
    expect(existsSync(join(here, 'shop'))).toBe(false)
    expect(result.output()).toMatch(/Every day:\s+npm run dev/)
    expect(result.output()).toContain('Done. Next: npm run dev')
    expect(result.output()).not.toMatch(/cd (\.\/)?shop/)
  })

  it('typed at the prompt: the folder name is the answer, so defaults built from it are right', async () => {
    const here = folder('shop')
    const { prompter } = scriptedPrompter({
      ...CUSTOM_ANSWERS,
      name: '.',
      review: 'create',
      dev: false,
    })
    const result = await run(
      ['--db', 'sqlite', '--no-git'],
      {},
      {
        cwd: here,
        interactiveTerminal: true,
        prompter,
      },
    )
    expect(result.code).toBe(0)
    expect(JSON.parse(readFileSync(join(here, 'package.json'), 'utf8')).name).toBe('shop')
    // The admin's default address comes from the folder's name, never from ".".
    expect(parseEnv(readFileSync(join(here, '.env'), 'utf8')).get('SEED_ADMIN_EMAIL')).toBe(
      'admin@shop.test',
    )
    expect(existsSync(join(here, 'shop'))).toBe(false)
  })

  it('a folder holding only .git is empty enough (a repository made first)', async () => {
    const here = folder('shop')
    mkdirSync(join(here, '.git'))
    writeFileSync(join(here, '.git', 'HEAD'), 'ref: refs/heads/main\n')
    const result = await run(['.', '--yes', '--db', 'sqlite', '--no-git'], {}, { cwd: here })
    expect(result.code).toBe(0)
    expect(existsSync(join(here, 'package.json'))).toBe(true)
    expect(readFileSync(join(here, '.git', 'HEAD'), 'utf8')).toBe('ref: refs/heads/main\n')
  })

  it('a folder with files is refused before anything is written', async () => {
    const here = folder('shop')
    writeFileSync(join(here, 'notes.txt'), 'mine')
    const result = await run(['.', '--yes', '--db', 'sqlite'], {}, { cwd: here })
    expect(result.code).toBe(1)
    expect(result.output()).toMatch(/This folder \(.*shop\) is not empty/)
    expect(existsSync(join(here, 'package.json'))).toBe(false)
  })

  it('a folder whose name cannot be a project name is refused with a fixed one', async () => {
    const here = folder('My Shop')
    const result = await run(['.', '--yes', '--db', 'sqlite'], {}, { cwd: here })
    expect(result.code).toBe(1)
    expect(result.output()).toContain('The current folder "My Shop" cannot be the project name')
    expect(result.output()).toContain('npm create strutvane@latest my-shop')
    expect(result.output()).not.toMatch(/must be lowercase.*must be lowercase/s)
  })

  it('a failed write keeps what the folder held before (.git), and removes only its own files', async () => {
    const here = folder('shop')
    mkdirSync(join(here, '.git'))
    let writes = 0
    await expect(
      writeProjectFiles(
        here,
        [
          { path: 'a.txt', content: 'a' },
          { path: 'b.txt', content: 'b' },
        ],
        async (path, content) => {
          if (++writes === 2) throw new Error('disk full')
          writeFileSync(path, content)
        },
      ),
    ).rejects.toThrow('disk full')
    expect(existsSync(join(here, '.git'))).toBe(true)
    expect(existsSync(join(here, 'a.txt'))).toBe(false)
  })
})

describe('B-23 (installer side): the summaries cd relative to where you are', () => {
  it('cd is relative, quoted when needed, and left out inside the project', () => {
    const code = join('C:', 'code')
    expect(commandIn(join(code, 'acme'), code, 'npm run dev')).toBe('cd ./acme; npm run dev')
    expect(commandIn(join(code, 'acme'), join(code, 'acme'), 'npm run dev')).toBe('npm run dev')
    // Forward slashes and single quotes on every system (0.5.5): see acceptance-0-5-5.test.ts.
    expect(commandIn(join(code, 'dir with spaces', 'acme'), code, 'npm run dev')).toBe(
      "In PowerShell or Git Bash: cd './dir with spaces/acme'; npm run dev",
    )
    const options = resolveOptions({ name: 'acme', database: 'sqlite' }, code)
    expect(inProject(options, undefined, 'npm run dev')).toBe('cd ./acme; npm run dev')
    expect(inProject(options, join(code, 'acme'), 'npm run dev')).toBe('npm run dev')
  })

  it('a teammate resuming in a clone with another folder name gets no wrong cd', async () => {
    const created = await run(['acme', '--yes', '--db', 'sqlite', '--no-git'])
    expect(created.code).toBe(0)
    const project = join(created.cwd, 'acme')
    const resumed = await run(['--resume', project], {}, { cwd: project })
    expect(resumed.code).toBe(0)
    expect(resumed.output()).toMatch(/Every day:\s+npm run dev/)
    expect(resumed.output()).not.toMatch(/cd (\.\/)?acme/)
    const lines = readyLines(
      resolveOptions({ name: 'acme', database: 'sqlite' }, created.cwd),
      [],
      true,
      false,
      project,
    )
    expect(lines.find((line) => line.startsWith('Every day:'))).toMatch(/Every day:\s+npm run dev$/)
    expect(parseEnv(readFileSync(join(project, '.env'), 'utf8')).get('DB_CONNECTION')).toBe(
      'sqlite',
    )
  })
})
