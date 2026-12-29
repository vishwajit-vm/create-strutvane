/**
 * Real Docker smoke tests (skipped unless Docker runs Linux containers here): the installer runs
 * in Docker mode for real, so containers start, `npm install`, migrations and seeding run INSIDE the app
 * container, and `node strut` on the host forwards into it. The Strutvane packages are local
 * stand-ins (`STRUT_LOCAL_PACKAGES`), copied into the project, so the container sees them.
 *
 * Isolation: every run uses a unique Compose project name (`s13-<kind>-<random>`), and cleanup
 * removes exactly that project's containers and volumes. Other stacks on this machine are never
 * touched (the names cannot collide, and nothing here lists or stops other projects).
 *
 * Interrupted runs (issue #26): every stack, container and image started here carries the test
 * labels (`helpers/test-stacks.ts`; the installer's and strut.js's own compose calls get them
 * through the preload `helpers/compose-label-hook.ts`). They are removed in `afterAll`, on
 * SIGINT/SIGTERM/SIGHUP/exit, by the global teardown, and, when all of those were skipped (a
 * killed process), by a later run's global setup once they are stale. Project folders live in
 * this run's folder under `RUNS_ROOT`.
 *
 * MySQL and PostgreSQL download their drivers (mysql2, pg) inside the container, so those two
 * also need the npm registry.
 */
import { type ChildProcess, spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, inject, it } from 'vitest'
import { parseEnv } from '../src/env-file.ts'
import { composeProjectName } from '../src/names.ts'
import { linuxDockerWorks } from './helpers/docker.ts'
import { tempFolder } from './helpers/fakes.ts'
import { localPackages } from './helpers/local-packages.ts'
import { labelFlags, testLabels } from './helpers/test-stacks.ts'
import {
  currentRunId,
  labelHookEnv,
  onInterrupt,
  removeRun,
  runFolder,
} from './helpers/test-stacks-docker.ts'

const PACKAGES = localPackages()

const CLI = fileURLToPath(new URL('../src/cli.ts', import.meta.url))
const dockerWorks = linuxDockerWorks()
/** This run's id (from the global setup), the value of every label set here. */
const RUN_ID = inject('strutTestRunId') ?? currentRunId()

/** Projects created here, removed in afterAll (only these). */
const created: { project: string; directory: string }[] = []
const children: ChildProcess[] = []

/**
 * The Docker name of a created project: the one its .env holds (issue #20: the folder name plus a
 * random code), else the plain name (a project whose .env was never written).
 */
function composeProject(entry: { project: string; directory: string }): string {
  const file = join(entry.directory, '.env')
  const stored = existsSync(file)
    ? parseEnv(readFileSync(file, 'utf8')).get('COMPOSE_PROJECT_NAME')
    : undefined
  return stored ?? composeProjectName(entry.project)
}

/** Remove this file's stacks: by name (as before), then everything carrying this run's label. */
function removeStacks(): void {
  for (const child of children) child.kill()
  for (const entry of created) {
    const { directory } = entry
    const project = composeProject(entry)
    const composeFile = join(directory, 'docker', 'compose.yaml')
    const args = existsSync(composeFile)
      ? [
          'compose',
          '-p',
          project,
          '--env-file',
          join(directory, '.env'),
          '-f',
          composeFile,
          'down',
          '-v',
          '--remove-orphans',
          '--timeout',
          '2',
        ]
      : ['compose', '-p', project, 'down', '-v', '--remove-orphans', '--timeout', '2']
    spawnSync('docker', args, { encoding: 'utf8', timeout: 120_000 })
  }
  removeRun(RUN_ID)
}

// Also on Ctrl+C / SIGTERM / exit of this worker, where afterAll never runs (issue #26).
const stopCleanup = onInterrupt(removeStacks)
afterAll(() => stopCleanup(), 180_000)

/** A new project root in this run's folder (deleted by the global teardown). */
function projectRoot(prefix: string): string {
  return mkdtempSync(join(runFolder(RUN_ID), prefix))
}

/** A clean environment without the test runner's npm variables or git identity. */
function cleanEnvironment(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {}
  for (const [key, value] of Object.entries(process.env)) {
    if (!/^(npm_|GIT_|CI$)/i.test(key)) env[key] = value
  }
  return { ...env, STRUT_LOCAL_PACKAGES: PACKAGES, ...labelHookEnv(RUN_ID, env) }
}

/** Create a project in Docker mode and register it for cleanup. */
function createProject(kind: string, flags: string[]) {
  const root = projectRoot(`s13-${kind}-`)
  // The process id makes names from two test runs at the same time impossible to collide (the
  // random part keeps two projects of one run apart). Ports are not fixed: each run's installer
  // picks free ones and moves away from any taken at `compose up` (see database.ts).
  const project = `s13-${kind}-${process.pid.toString(36)}-${Math.random().toString(36).slice(2, 6)}`
  const directory = join(root, project)
  created.push({ project, directory })
  const result = spawnSync(
    process.execPath,
    // --no-agents: no stand-in for @strutvane/agent-tools, a catalogue add-on (see test/e2e.test.ts).
    [CLI, project, '--yes', '--docker', '--no-git', '--testing', 'none', '--no-agents', ...flags],
    {
      cwd: root,
      env: cleanEnvironment(),
      encoding: 'utf8',
      timeout: 600_000,
    },
  )
  const env = () => parseEnv(readFileSync(join(directory, '.env'), 'utf8'))
  return {
    code: result.status ?? -1,
    output: `${result.stdout}${result.stderr}`,
    project,
    directory,
    env,
  }
}

/** `docker compose ... exec -T <service> <command>` for a created project. */
function execIn(
  created: { project: string; directory: string },
  service: string,
  command: string[],
  env: Record<string, string> = {},
) {
  const forwarded = Object.keys(env).flatMap((name) => ['-e', name])
  const result = spawnSync(
    'docker',
    [
      'compose',
      '-p',
      composeProject(created),
      '--env-file',
      join(created.directory, '.env'),
      '-f',
      join(created.directory, 'docker', 'compose.yaml'),
      'exec',
      '-T',
      ...forwarded,
      service,
      ...command,
    ],
    { encoding: 'utf8', env: { ...process.env, ...env }, timeout: 60_000 },
  )
  return { code: result.status ?? -1, output: `${result.stdout}${result.stderr}`.trim() }
}

/** GET http://127.0.0.1:<port><path> with a Host header. */
function get(
  port: number,
  path: string,
  host = `localhost:${port}`,
): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path, headers: { host } }, (res) => {
      let body = ''
      res.on('data', (chunk: Buffer) => {
        body += chunk.toString()
      })
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body }))
    })
    req.on('error', reject)
    req.end()
  })
}

/** Poll until `check` passes (the dev server needs a moment to start inside the container). */
async function eventually<T>(check: () => Promise<T>, timeoutMs = 30_000): Promise<T> {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    try {
      return await check()
    } catch (error) {
      if (Date.now() > deadline) throw error
      await new Promise((resolve) => setTimeout(resolve, 500))
    }
  }
}

describe.skipIf(!dockerWorks)('real Docker mode (everything in containers)', () => {
  it('SQLite: app + Mailpit start, npm install / migrate / seed run in the container, node strut forwards, npm run dev serves', async () => {
    const result = createProject('sqlite', ['--db', 'sqlite'])
    expect(result.code, result.output).toBe(0)
    expect(result.output).toMatch(/Containers running and healthy \(app, mailpit\)/)
    expect(result.output).toMatch(/Dependencies installed with npm/)
    expect(result.output).toMatch(/Admin created/)
    // node_modules lives in the named volume: on the host it is at most the empty mount point.
    const hostModules = join(result.directory, 'node_modules')
    expect(existsSync(hostModules) ? readdirSync(hostModules) : []).toEqual([])
    expect(existsSync(join(result.directory, 'database', 'database.sqlite'))).toBe(true)

    // node strut on the host runs inside the container.
    const help = spawnSync(process.execPath, ['strut.js', 'list'], {
      cwd: result.directory,
      env: { ...process.env, ...labelHookEnv(RUN_ID) },
      encoding: 'utf8',
      timeout: 60_000,
    })
    expect(help.status, `${help.stdout}${help.stderr}`).toBe(0)
    expect(help.stdout).toMatch(/migrate \[--seed\]/)

    // npm run dev → node strut dev → docker compose exec app node strut dev, served on 127.0.0.1.
    const port = Number(result.env().get('APP_PORT'))
    const dev = spawn(process.execPath, ['strut.js', 'dev'], {
      cwd: result.directory,
      env: { ...process.env, ...labelHookEnv(RUN_ID) },
      windowsHide: true,
    })
    children.push(dev)
    const home = await eventually(() => get(port, '/'))
    expect(home.status).toBe(200)
    expect(home.body).toContain(result.project)
    expect(await get(port, '/up')).toEqual({ status: 200, body: '{"status":"ok"}' })
    expect((await get(port, '/', 'evil.example')).status).toBe(403)
    dev.kill()

    // The Mailpit inbox answers on the host's 127.0.0.1 only.
    const mail = await eventually(() => get(Number(result.env().get('FORWARD_MAILPIT_PORT')), '/'))
    expect(mail.status).toBe(200)
  }, 600_000)

  it('MySQL (the default): the database is healthy, migrated and seeded through mysql2 inside the container', () => {
    const result = createProject('mysql', [])
    expect(result.code, result.output).toBe(0)
    const env = result.env()
    const users = execIn(
      result,
      'db',
      [
        'mysql',
        '-N',
        '-B',
        '-u',
        env.get('DB_USERNAME') ?? '',
        env.get('DB_DATABASE') ?? '',
        '-e',
        // The first admin (sample users from the skeleton's seeder come on top).
        "SELECT COUNT(*) FROM users WHERE email LIKE 'admin@%'",
      ],
      {
        MYSQL_PWD: env.get('DB_PASSWORD') ?? '',
      },
    )
    expect(users.output).toMatch(/^1$/m)
    const databases = execIn(
      result,
      'db',
      ['mysql', '-N', '-B', '-u', env.get('DB_USERNAME') ?? '', '-e', 'SHOW DATABASES'],
      { MYSQL_PWD: env.get('DB_PASSWORD') ?? '' },
    )
    expect(databases.output).toContain(env.get('DB_TEST_DATABASE') ?? 'missing')
  }, 600_000)

  it('PostgreSQL: the app role is not a superuser and cannot bypass row-level security', () => {
    const result = createProject('pg', ['--db', 'postgres'])
    expect(result.code, result.output).toBe(0)
    const env = result.env()
    const asApp = (sql: string) =>
      execIn(
        result,
        'db',
        [
          'psql',
          '-h',
          '127.0.0.1',
          '-U',
          env.get('DB_USERNAME') ?? '',
          '-d',
          env.get('DB_DATABASE') ?? '',
          '-tAc',
          sql,
        ],
        {
          PGPASSWORD: env.get('DB_PASSWORD') ?? '',
        },
      )
    expect(
      asApp('SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user').output,
    ).toBe('f|f')
    expect(asApp("SELECT tableowner FROM pg_tables WHERE tablename = 'users'").output).toBe(
      env.get('DB_MIGRATION_USERNAME'),
    )
    expect(asApp("SELECT COUNT(*) FROM users WHERE email LIKE 'admin@%'").output).toBe('1')
    expect(
      asApp(
        `SELECT datname FROM pg_database WHERE datname = '${env.get('DB_TEST_DATABASE') ?? ''}'`,
      ).output,
    ).toBe(env.get('DB_TEST_DATABASE'))
  }, 600_000)
})

/** Images and containers this file builds for the production image test (removed in afterAll). */
const images: string[] = []
const productionContainers: string[] = []
afterAll(() => {
  // With its anonymous volumes (`-v`): `rm -f` alone left one volume behind per run.
  for (const name of productionContainers)
    spawnSync('docker', ['rm', '-fv', name], { encoding: 'utf8', timeout: 60_000 })
  for (const image of images)
    spawnSync('docker', ['rmi', '-f', image], { encoding: 'utf8', timeout: 60_000 })
}, 120_000)

/** Run docker, failing the test with its output when it fails. */
function dockerOk(args: string[], timeout = 300_000): string {
  const result = spawnSync('docker', args, { encoding: 'utf8', timeout })
  if (result.status !== 0)
    throw new Error(`docker ${args.join(' ')}: ${result.stdout}${result.stderr}`)
  return result.stdout.trim()
}

// ADR-0021: the committed production Dockerfile, built and run for real. Before this test the
// image built but crashed at start (sources missing), listened on 127.0.0.1 inside the container,
// waited 10 s for SIGKILL on `docker stop`, and gave the app user write access to its own code.
describe.skipIf(!dockerWorks)('the generated production image (ADR-0021)', () => {
  it('runs as non-root, holds no .env or secret, passes its HEALTHCHECK, survives --read-only and stops cleanly on SIGTERM', async () => {
    const root = projectRoot('s13-prod-')
    const name = `s13-prod-${process.pid.toString(36)}-${Math.random().toString(36).slice(2, 6)}`
    const install = spawnSync(
      process.execPath,
      [
        CLI,
        name,
        '--yes',
        '--no-docker',
        '--db',
        'sqlite',
        '--deploy',
        'docker',
        '--no-git',
        '--no-dev',
        '--testing',
        'none',
        '--no-agents',
      ],
      {
        cwd: root,
        env: cleanEnvironment(),
        encoding: 'utf8',
        timeout: 600_000,
      },
    )
    expect(install.status, `${install.stdout}${install.stderr}`).toBe(0)
    const directory = join(root, name)
    // Test only: the image must also see the local package stand-ins (a real app installs from
    // npm). The generated files keep .strutvane/local/ out of the build context (#111).
    const dockerfile = readFileSync(join(directory, 'Dockerfile'), 'utf8')
    expect(dockerfile).toMatch(/^ENV LOG_CHANNEL=stderr$/m)
    writeFileSync(
      join(directory, 'Dockerfile'),
      dockerfile
        .replaceAll(
          'COPY package.json package-lock.json .npmrc ./\n',
          'COPY package.json package-lock.json .npmrc ./\nCOPY .strutvane/local/packages ./.strutvane/local/packages\n',
        )
        .replace(
          'COPY --from=deps /app/node_modules ./node_modules\n',
          'COPY --from=deps /app/node_modules ./node_modules\nCOPY --from=deps /app/.strutvane/local/packages ./.strutvane/local/packages\n',
        ),
    )
    const ignore = readFileSync(join(directory, '.dockerignore'), 'utf8')
    expect(ignore).toContain('.strutvane/local/\n')
    writeFileSync(
      join(directory, '.dockerignore'),
      ignore.replace('.strutvane/local/\n', '.strutvane/local/*\n!.strutvane/local/packages/\n'),
    )
    const secrets = parseEnv(readFileSync(join(directory, '.env'), 'utf8'))
    const image = `${name}:audit`
    images.push(image)
    const labels = labelFlags(testLabels(RUN_ID, directory))
    dockerOk(['build', ...labels, '-t', image, directory], 600_000)

    // No layer holds .env, and no secret value from .env appears anywhere in the image.
    // (process.env in the HEALTHCHECK command is code, not a file.)
    expect(dockerOk(['history', '--no-trunc', '--format', '{{.CreatedBy}}', image])).not.toMatch(
      /(?<!process)\.env\b/,
    )
    const scan = dockerOk([
      'run',
      '--rm',
      '--entrypoint',
      'sh',
      image,
      '-c',
      'id -u; find / -xdev -name ".env*" 2>/dev/null; grep -rl -e "$0" -e "$1" /app 2>/dev/null; echo end',
      secrets.get('APP_KEY') ?? 'x',
      secrets.get('APP_KEY') ?? 'x',
    ])
    expect(scan.split('\n')).toEqual(['1000', 'end'])
    expect(
      dockerOk([
        'run',
        '--rm',
        '--entrypoint',
        'sh',
        image,
        '-c',
        'touch /app/strut.js 2>&1 || echo read-only',
      ]),
    ).toMatch(/read-only/)

    // Run it like a host would: settings as environment variables, the port published by us.
    const container = `${name}-run`
    productionContainers.push(container)
    dockerOk([
      'run',
      '-d',
      ...labels,
      '--read-only',
      '--name',
      container,
      '-p',
      '127.0.0.1::3000',
      '-e',
      'APP_KEY=from-the-platform',
      image,
    ])
    const port = Number(dockerOk(['port', container, '3000/tcp']).split('\n')[0]?.split(':').at(-1))
    const deadline = Date.now() + 90_000
    let health = ''
    while (Date.now() < deadline) {
      health = dockerOk(['inspect', '--format', '{{.State.Health.Status}}', container])
      if (health === 'healthy' || health === 'unhealthy') break
      await new Promise((resolve) => setTimeout(resolve, 1000))
    }
    expect(health, dockerOk(['logs', container])).toBe('healthy')
    expect(await get(port, '/up')).toEqual({ status: 200, body: '{"status":"ok"}' })
    // Logs go to stderr as JSON (ADR-0022, #7): the platform collects them.
    expect(dockerOk(['inspect', '--format', '{{.Config.Env}}', container])).toMatch(
      /LOG_CHANNEL=stderr.*LOG_FORMAT=json/,
    )

    const started = Date.now()
    dockerOk(['stop', '-t', '10', container])
    expect(Date.now() - started).toBeLessThan(6000) // SIGTERM handled; not the 10 s kill
    expect(dockerOk(['inspect', '--format', '{{.State.ExitCode}}', container])).toBe('0')
  }, 900_000)
})

describe.skipIf(dockerWorks)('real Docker mode', () => {
  it('is skipped: Docker with Linux containers is not available on this machine', () => {
    writeFileSync(join(tempFolder(), 'skipped.txt'), 'docker not available')
  })
})
