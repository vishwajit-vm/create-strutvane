/**
 * A fake world of external programs (npm, docker, git, `node strut`) for the step runner tests.
 * Each program answers like the real one on success; a test overrides one program to fail.
 *
 * @module
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseEnv } from '../../src/env-file.ts'
import type { CommandSpec } from '../../src/spawn.ts'
import { MUST_BE_IGNORED } from '../../src/steps/git.ts'
import { MINIMUM_VERSIONS } from '../../src/version.ts'
import { type FakeAnswer, fakeSpawner } from './fakes.ts'

/** Which program a call is. */
export type Program = 'npm' | 'docker' | 'git' | 'strut'

/** Per-program overrides; return `undefined` to fall back to the normal success answer. */
export type ProgramOverrides = Partial<
  Record<Program, (spec: CommandSpec, nth: number) => FakeAnswer>
>

/** In `docker compose ... exec ... app <command>`, the command run inside the container. */
export function insideApp(spec: CommandSpec): readonly string[] | undefined {
  if (spec.args[0] !== 'compose' || !spec.args.includes('exec')) return undefined
  return spec.args.slice(spec.args.indexOf('app') + 1)
}

/** Classify a call by program (commands run inside the app container count as that program). */
export function programOf(spec: CommandSpec): Program {
  const inside = insideApp(spec)
  if (inside?.[0] === 'npm') return 'npm'
  if (inside?.[0] === 'node' && inside[1] === 'strut') return 'strut'
  if (spec.args[0]?.endsWith('npm-cli.js') === true) return 'npm'
  if (spec.args[0] === 'strut.js') return 'strut'
  if (spec.command === 'git') return 'git'
  return 'docker'
}

/**
 * Projects whose database the fake `node strut migrate` has migrated, so a later
 * `migrate:status` lists a migration as run (the resume re-check, I-05). Keyed by the project
 * folder: every test uses its own temporary folder.
 */
const migrated = new Set<string>()

/** The fake app container's node_modules: every package at its minimum version (I-04). */
function installedVersionsAnswer(spec: CommandSpec): FakeAnswer {
  const inside = insideApp(spec) ?? []
  const names: unknown = JSON.parse(inside[3] ?? '[]')
  const versions = Object.fromEntries(
    (Array.isArray(names) ? names : []).map((name) => [
      String(name),
      MINIMUM_VERSIONS[String(name)] ?? '0.5.4',
    ]),
  )
  return { output: `${JSON.stringify(versions)}\n` }
}

/** npm on this computer: leave the framework in node_modules, like a real install. */
function hostInstall(spec: CommandSpec): void {
  if (!['install', 'ci'].includes(spec.args[1] ?? '')) return
  const folder = join(spec.cwd, 'node_modules', '@strutvane', 'framework')
  mkdirSync(folder, { recursive: true })
  writeFileSync(
    join(folder, 'package.json'),
    JSON.stringify({
      name: '@strutvane/framework',
      version: MINIMUM_VERSIONS['@strutvane/framework'],
    }),
  )
}

/** The successful answer of each real program. */
function success(spec: CommandSpec): FakeAnswer {
  const program = programOf(spec)
  if (program === 'npm') {
    if (insideApp(spec) === undefined) hostInstall(spec)
    return { output: 'added 1 package in 1s' }
  }
  const inside = insideApp(spec)
  if (inside?.[0] === 'node' && inside[1] === '-e') return installedVersionsAnswer(spec)
  if (program === 'strut' && spec.args.includes('migrate:status'))
    return statusEnvelope(undefined, migrated.has(spec.cwd))
  if (program === 'strut' && spec.args.includes('migrate')) migrated.add(spec.cwd)
  if (program === 'strut')
    return {
      output: 'Migrations run (3 new, 3 total)\nAdmin created: admin@acme.test\nDatabase seeded\n',
    }
  if (program === 'docker' && spec.args[0] === 'info') return { output: '29.8.2 linux\n' }
  if (program === 'docker' && spec.args[0] === 'compose' && spec.args.includes('port'))
    return publishedPort(spec)
  if (program === 'git') {
    const [command, flag] = spec.args
    if (command === 'rev-parse' && flag === '--show-toplevel')
      return { code: 128, output: 'fatal: not a git repository' }
    if (command === 'check-ignore') return { output: `${MUST_BE_IGNORED.join('\n')}\n` }
    if (command === 'diff')
      return { output: '.env.example\npackage.json\npackage-lock.json\nstrut.js\n' }
  }
  return undefined
}

/**
 * What `docker compose port <service> <port>` prints when the port is published where `.env` says:
 * `127.0.0.1:<port>` (the database step checks every published port after `up`).
 */
function publishedPort(spec: CommandSpec): FakeAnswer {
  const service = spec.args[spec.args.indexOf('port') + 1]
  const key =
    service === 'app' ? 'APP_PORT' : service === 'db' ? 'FORWARD_DB_PORT' : 'FORWARD_MAILPIT_PORT'
  const file = join(spec.cwd, '.env')
  const env = existsSync(file) ? parseEnv(readFileSync(file, 'utf8')) : new Map<string, string>()
  return { output: `127.0.0.1:${env.get(key) ?? ''}\n` }
}

/**
 * What the real framework's `node strut migrate:status --json` prints (its `--json` envelope,
 * schemaVersion 1): on success the migrations, on a driver failure `internal_error` with the
 * driver's own message (seen for real against MySQL 8.4 and PostgreSQL 18, 2026-11-27).
 *
 * @example
 * statusEnvelope({ error: "Unknown database 'acme'" }) // exit 1, the framework's error envelope
 */
export function statusEnvelope(
  failure?: { readonly error: string },
  migratedBefore = false,
): {
  code: number
  output: string
} {
  const first = '0001_01_01_000000_create_users_table'
  const body =
    failure === undefined
      ? {
          schemaVersion: 1,
          ok: true,
          command: 'migrate:status',
          exitCode: 0,
          data: migratedBefore
            ? { ran: [first], pending: [], drift: [] }
            : { ran: [], pending: [first], drift: [] },
          warnings: [],
        }
      : {
          schemaVersion: 1,
          ok: false,
          command: 'migrate:status',
          exitCode: 1,
          data: null,
          error: {
            code: 'internal_error',
            message: `Unexpected error: ${failure.error}`,
            hint: 'Run again with --verbose for the stack trace, and report the bug.',
          },
          warnings: [],
        }
  return { code: body.exitCode, output: `${JSON.stringify(body, null, 2)}\n` }
}

/**
 * A fake spawner where every program succeeds unless overridden. `nth` counts calls per program,
 * so "fail the first time, then succeed" is one line.
 *
 * @example
 * const world = fakePrograms({ npm: (_spec, nth) => (nth === 1 ? { code: 1, output: 'ECONNRESET' } : undefined) })
 */
export function fakePrograms(overrides: ProgramOverrides = {}): ReturnType<typeof fakeSpawner> {
  const counts = new Map<Program, number>()
  return fakeSpawner((spec) => {
    const program = programOf(spec)
    const nth = (counts.get(program) ?? 0) + 1
    counts.set(program, nth)
    return overrides[program]?.(spec, nth) ?? success(spec)
  })
}
