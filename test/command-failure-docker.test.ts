/**
 * Docker mode runs `node strut migrate --seed` through `docker compose exec -T app …`, so a
 * failure can be Docker's own rather than the framework's: a stopped container, a missing
 * service, an engine that does not answer, Compose refusing its input
 * (test/fixtures/docker-exec-output.ts, captured with Compose v5.5.1, 2026-12-23; older wording
 * marked DERIVED there). Setup names each, and the framework's own report always wins over a line
 * that merely looks like Docker's. Issue #25.
 */
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { type InstallerEnvironment, main } from '../src/main.ts'
import { loadState } from '../src/setup-state.ts'
import { commandFailure } from '../src/steps/command-failure.ts'
import {
  EXEC_BAD_PROJECT_NAME,
  EXEC_CONTAINER_STOPPED,
  EXEC_ENGINE_DOWN,
  EXEC_ENGINE_DOWN_UNIX,
  EXEC_ENGINE_DOWN_WINDOWS_OLD,
  EXEC_ENV_FILE_MISSING,
  EXEC_MISSING_SERVICE,
  EXEC_MISSING_SERVICE_COMPOSE_2,
  EXEC_NEVER_STARTED,
  EXEC_NO_NODE,
} from './fixtures/docker-exec-output.ts'
import { type CapturedRun, MIGRATION_FAILED_MIGRATE } from './fixtures/framework-output.ts'
import { MYSQL_HOST_NOT_FOUND_MIGRATE } from './fixtures/framework-output-mysql.ts'
import { fakeEnvironment, tempFolder } from './helpers/fakes.ts'
import { fakePrograms, type ProgramOverrides } from './helpers/programs.ts'

const of = (run: CapturedRun) => commandFailure(run.output, run.code)

describe("Docker's own failures around docker compose exec", () => {
  it('a stopped, never-started or unknown service → container not running', () => {
    for (const run of [EXEC_CONTAINER_STOPPED, EXEC_NEVER_STARTED]) {
      expect(of(run)).toEqual({
        cause: 'container-not-running',
        message: 'service "app" is not running',
      })
    }
    expect(of(EXEC_MISSING_SERVICE)).toEqual({
      cause: 'container-not-running',
      message: 'service "apps" is not running',
    })
    expect(of(EXEC_MISSING_SERVICE_COMPOSE_2).cause).toBe('container-not-running')
  })

  it('an engine that does not answer → docker-engine, on every CLI wording', () => {
    for (const run of [EXEC_ENGINE_DOWN, EXEC_ENGINE_DOWN_UNIX, EXEC_ENGINE_DOWN_WINDOWS_OLD]) {
      expect(of(run)).toMatchObject({ cause: 'docker-engine' })
      expect(of(run).message).toBe(run.output.trim())
    }
  })

  it("Compose refusing its own input, or the container lacking node → docker, Docker's words", () => {
    for (const run of [EXEC_ENV_FILE_MISSING, EXEC_BAD_PROJECT_NAME, EXEC_NO_NODE]) {
      expect(of(run)).toEqual({ cause: 'docker', message: run.output.trim() })
    }
  })

  it("the framework's report wins over a line that quotes Docker", () => {
    // A migration whose message quotes Compose's words is still the framework's failed migration.
    const quoting = `error 2026_01_01_x: 2026_01_01_x failed: service "app" is not running
  → Nothing from this migration was applied (it ran in one transaction). Fix the migration or the data, then run node strut migrate again.
`
    expect(commandFailure(quoting, 1).cause).toBe('other')
    expect(commandFailure(quoting, 1).hint).toContain('Nothing from this migration was applied')
    // An envelope's code wins, whatever lines precede it.
    const envelope = `service "app" is not running\n${'{\n  "schemaVersion": 1,\n  "ok": false,\n  "command": "migrate",\n  "exitCode": 1,\n  "data": null,\n  "error": {\n    "code": "migration_failed",\n    "message": "boom"\n  },\n  "warnings": []\n}\n'}`
    expect(commandFailure(envelope, 1)).toMatchObject({ cause: 'failed-run' })
  })

  it("only a whole line in Docker's exact shape counts; anything else keeps the framework's words", () => {
    for (const output of [
      'the service "app" is not running yet\n', // not the whole line
      'Service "app" is not running\n', // not Compose's casing
      'error: failed to connect to the docker API? no\n',
      'npm ERR! OCI runtime exec failed? no\n',
    ]) {
      expect(commandFailure(output, 1).cause).toBe('other')
      expect(commandFailure(output, 1).message).toBe(output.trim().replace(/^error\s+/, ''))
    }
  })

  it('the driver inside the container not finding the db service → unreachable', () => {
    expect(of(MYSQL_HOST_NOT_FOUND_MIGRATE)).toMatchObject({
      cause: 'unreachable',
      message: 'getaddrinfo ENOTFOUND db',
    })
  })
})

async function run(
  argv: string[],
  overrides: ProgramOverrides,
  extra: Partial<InstallerEnvironment> = {},
) {
  const cwd = tempFolder()
  const world = fakePrograms(overrides)
  const session = fakeEnvironment({ ...extra, cwd, argv, spawn: world.spawn })
  const code = await main(session.environment)
  return { code, cwd, output: session.output }
}

/** `docker compose exec … app node strut migrate --seed` fails with `failure`. */
const execFails = (failure: CapturedRun): ProgramOverrides => ({
  strut: (spec) =>
    spec.args.includes('migrate') && !spec.args.includes('migrate:status')
      ? { code: failure.code, output: failure.output }
      : undefined,
})

const docker = ['acme', '--yes', '--docker', '--no-git', '--db', 'postgres']

describe('the migrate step in Docker mode says what Docker said', () => {
  it('a stopped app container → start the containers, never "could not be reached"', async () => {
    const result = await run(docker, execFails(EXEC_CONTAINER_STOPPED))
    expect(result.code).toBe(2)
    const output = result.output()
    expect(output).toContain(
      'The app container is not running, so migrations did not run (docker compose said: service "app" is not running).',
    )
    expect(output).toContain('Start the containers with node strut services:up')
    expect(output).not.toMatch(/could not be reached|report the bug/)
    expect(loadState(join(result.cwd, 'acme')).steps.migrate.status).toBe('failed')
  })

  it('an engine that stopped answering → start Docker Desktop', async () => {
    const result = await run(docker, execFails(EXEC_ENGINE_DOWN))
    expect(result.code).toBe(2)
    const output = result.output()
    expect(output).toContain(
      'Docker stopped answering, so migrations did not run: failed to connect to the docker API',
    )
    expect(output).toContain('Start Docker Desktop and wait until it says "running"')
    expect(loadState(join(result.cwd, 'acme')).steps.migrate.status).toBe('failed')
  })

  it("Compose refusing its input → Docker's words and the log", async () => {
    for (const failure of [EXEC_ENV_FILE_MISSING, EXEC_NO_NODE]) {
      const result = await run(docker, execFails(failure))
      const output = result.output()
      expect(output).toContain(
        `Docker could not run node strut migrate --seed (exit code ${failure.code}): ${failure.output.trim()}`,
      )
      expect(output).toContain('full log:')
    }
  })

  it("a framework failure inside the container is still the framework's", async () => {
    const result = await run(docker, execFails(MIGRATION_FAILED_MIGRATE))
    const output = result.output()
    expect(output).toContain('node strut migrate --seed failed (exit code 1)')
    expect(output).toContain('relation "ghosts" already exists')
    expect(output).not.toContain('Docker could not run')
  })

  it('the db service gone (driver: ENOTFOUND db) → start the database with services:up', async () => {
    const result = await run(docker, execFails(MYSQL_HOST_NOT_FOUND_MIGRATE))
    const output = result.output()
    expect(output).toContain(
      'The database could not be reached, so migrations did not run: getaddrinfo ENOTFOUND db',
    )
    expect(output).toContain('Start the database (node strut services:up)')
  })
})
