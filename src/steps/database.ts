/**
 * Step "database": make the database (and, in Docker mode, every container) ready.
 *
 * - **Docker mode:** check the docker CLI, the engine and Compose v2; claim the Compose project
 *   name for a new `.env` (leftover data of an earlier project with the same name is removed or
 *   avoided, `docker-leftovers.ts`); write the host user id on Linux; then `docker compose ... up -d --wait` starts app, database and Mailpit. `--wait`
 *   returns only when the health checks pass. For SQLite the file is also created.
 * - **SQLite without Docker:** create `database/database.sqlite` (an empty file is a valid empty
 *   database).
 * - **Your own MySQL/PostgreSQL:** a quick TCP check that something answers at DB_HOST:DB_PORT, so
 *   a wrong host or a stopped server is reported here, with Retry, instead of as a cryptic
 *   migration error; then `node strut migrate:status --json` checks the login and the database.
 *   Nothing is created: a missing database stops setup with the exact SQL to run once.
 *
 * @module
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { createConnection } from 'node:net'
import { join } from 'node:path'
import { DOCKER_INFO_ARGS, runsWindowsContainers } from '../docker-info.ts'
import { parseEnv, setEnvValue } from '../env-file.ts'
import { DATABASE_LABELS } from '../options.ts'
import { pickFreePort } from '../ports.ts'
import { printableLine } from '../printable.ts'
import { lastLines } from '../spawn.ts'
import { serviceContainers } from '../templates/compose.ts'
import { commandFailure, usefulHint } from './command-failure.ts'
import { compose, composeArgs } from './compose.ts'
import {
  frameworkPermissionFailure,
  migrationLogin,
  permissionFailure,
  rlsRoleWarning,
} from './database-rights.ts'
import { claimComposeName } from './docker-leftovers.ts'
import { envValue, readEnvFile, writeEnvFile } from './env-io.ts'
import { connectionProblem, createDatabaseSql, readEnvelope } from './own-server-check.ts'
import { failed, retryHint, type Step, type StepContext, type StepOutcome } from './types.ts'

/** Output that means "the published port is taken" (Linux, macOS and Windows wordings). */
const PORT_TAKEN =
  /port is already allocated|address already in use|only one usage of each socket address|ports are not available/i

/**
 * The database step.
 *
 * @example
 * await databaseStep.run(context) // { status: 'done', message: 'Containers running and healthy (app, db, mailpit)' }
 */
export const databaseStep: Step = {
  id: 'database',
  title: 'Preparing the database',
  // Your own server is checked with the app's own driver, so npm installs first (see stepsFor).
  needs: (options) =>
    options.connection === undefined ? ['secrets', 'ports'] : ['secrets', 'ports', 'install'],
  applies: () => true,
  // Docker mode: `compose up -d --wait` on every setup (idempotent), so "Ready" is only printed
  // while the containers really run (acceptance D-08: after services:down, setup said Ready).
  everyRun: (options) => options.docker,
  run: async (context) => {
    const { database, docker } = context.options
    if (docker) return startContainers(context)
    if (database === 'sqlite') return createSqliteFile(context)
    return prepareOwnServer(context)
  },
}

/** SQLite: create the file (and its folder) if it does not exist yet. */
function createSqliteFile(context: StepContext): StepOutcome {
  const relative = envValue(context.directory, 'DB_DATABASE') ?? 'database/database.sqlite'
  const file = join(context.directory, relative)
  mkdirSync(join(file, '..'), { recursive: true })
  if (!existsSync(file)) writeFileSync(file, '')
  return { status: 'done', message: `SQLite database ready (${relative})` }
}

/** What a quick TCP probe of your own server found. */
export type Reach = 'ok' | 'refused' | 'not-found' | 'timeout' | 'other'

/** Try a TCP connection (3 seconds at most) and say what happened. */
export function reach(host: string, port: number): Promise<Reach> {
  return new Promise((resolvePromise) => {
    const socket = createConnection({ host, port })
    const finish = (result: Reach) => {
      socket.destroy()
      resolvePromise(result)
    }
    socket.setTimeout(3000, () => finish('timeout'))
    socket.once('connect', () => finish('ok'))
    socket.once('error', (error: NodeJS.ErrnoException) => {
      const code = error.code ?? ''
      finish(
        code === 'ECONNREFUSED'
          ? 'refused'
          : code === 'ENOTFOUND' || code === 'EAI_AGAIN'
            ? 'not-found'
            : code === 'ETIMEDOUT' || code === 'EHOSTUNREACH'
              ? 'timeout'
              : 'other',
      )
    })
  })
}

/**
 * The plain-language message for an unreachable server, with the control panels people use.
 *
 * @example
 * unreachableMessage('refused', 'MySQL', '127.0.0.1', 3306, 'darwin') // '... MAMP uses port 8889 ...'
 */
export function unreachableMessage(
  result: Exclude<Reach, 'ok'>,
  label: string,
  host: string,
  port: number,
  platform: NodeJS.Platform,
): string {
  if (result === 'refused') {
    const mamp =
      platform === 'darwin' && port === 3306 && label !== 'PostgreSQL'
        ? ' On a Mac with MAMP the port is 8889.'
        : ''
    const panel =
      label === 'PostgreSQL'
        ? 'Start PostgreSQL (Postgres.app, or its service).'
        : 'Start MySQL/MariaDB in your XAMPP, WAMP, MAMP or Laragon control panel (or its service).'
    return `Nothing is listening at ${host}:${port}, so ${label} is not running there. ${panel}${mamp}`
  }
  if (result === 'not-found')
    return `The host name "${host}" was not found. Check the database host.`
  if (result === 'timeout')
    return `${label} at ${host}:${port} did not answer within 3 seconds: a firewall, a VPN, or the wrong host?`
  return `${label} at ${host}:${port} could not be reached.`
}

/**
 * Your own server (XAMPP, WAMP, MAMP, Laragon, Postgres.app, a local install, remote/cloud):
 * 1. a quick TCP probe, so "not running" is said in plain words before any driver runs;
 * 2. `node strut migrate:status --json`: the framework opens the connection `migrate` will use,
 *    with the app's own driver and `.env`, so the login and the database are checked for real.
 *
 * Nothing is created here: the framework has no command that creates a database or roles (see
 * `own-server-check.ts`). A missing database, or a login without rights on it, stops setup
 * (fail closed, Retry / Skip / Stop) with the exact SQL an administrator runs once, for the app's
 * database and the test database; a refused login offers "Change the connection details".
 */
async function prepareOwnServer(context: StepContext): Promise<StepOutcome> {
  const env = parseEnv(readEnvFile(context.directory))
  const database = context.options.database === 'postgres' ? 'postgres' : 'mysql'
  const label = DATABASE_LABELS[context.options.database]
  const host = context.options.connection?.host ?? '127.0.0.1'
  const port = context.options.connection?.port ?? 0
  const viaSocket = (env.get('DB_SOCKET') ?? '') !== '' || (env.get('DB_URL') ?? '') !== ''
  const where = viaSocket ? 'your server' : `${host}:${port}`
  if (!viaSocket) {
    const result = await (context.probeServer ?? reach)(host, port)
    if (result !== 'ok') {
      return failed(
        'database-connection',
        unreachableMessage(result, label, host, port, process.platform),
        retryHint(context, 'Fix it (or change the connection details)'),
      )
    }
  }
  const secrets = databaseSecrets(env)
  const run = await context.spawn({
    command: context.execPath,
    args: ['strut.js', 'migrate:status', '--json'],
    cwd: context.directory,
    logFile: context.logFile,
    redact: secrets,
  })
  // What reaches the screen is redacted too: a driver message must never echo a password.
  const output = secrets.reduce((text, secret) => text.replaceAll(secret, '[redacted]'), run.output)
  const envelope = readEnvelope(output)
  // Connected: a fresh database lists every migration as pending. Drift (exit 1, no error) also
  // means the connection works; `migrate` reports the drift itself.
  if (run.code === 0 || (envelope !== undefined && envelope.error === undefined)) {
    const name = env.get('DB_DATABASE') ?? ''
    if (context.options.database === 'postgres' && context.options.teams) {
      // Only when the role really bypasses row-level security, as security:check finds (B-15).
      const warning = await rlsRoleWarning(context, secrets)
      // From `security:check` output: printable, one line.
      if (warning !== undefined) context.reporter.warn(printableLine(warning))
    }
    return {
      status: 'done',
      message: `${label} at ${where}: connected${name === '' ? '' : `, database ${name} ready`}`,
    }
  }
  const problem = connectionProblem(output)
  // migrate:status signs in as the migrations' login (DB_MIGRATION_USERNAME, else DB_USERNAME).
  const user = migrationLogin(env) || (context.options.connection?.username ?? '')
  if (problem.kind === 'database-missing') {
    const names = [env.get('DB_DATABASE') ?? '', env.get('DB_TEST_DATABASE') ?? '']
    return failed(
      'database-sql',
      `The database ${names[0] ?? ''} on ${label} at ${where} does not exist yet, or user "${user}" may not use it. Strutvane does not create databases: an administrator runs this once (for example in phpMyAdmin, HeidiSQL or psql):`,
      retryHint(context, 'Run it'),
      createDatabaseSql(database, names, user, problem.account),
    )
  }
  // Connects, but without rights on the database or its schema (B-14): the GRANT, not a bug report.
  // The framework's own report (0.5.6+) first: it gives only rights safe for the role that ran.
  const denied = frameworkPermissionFailure(context, output) ?? permissionFailure(context, problem)
  if (denied !== undefined) return denied
  if (problem.kind === 'login-refused') {
    // Framework 0.5.8+ names the keys it signed in with (`data.keys`); older output: the rule.
    const login =
      commandFailure(output, run.code).keys ??
      ((env.get('DB_MIGRATION_USERNAME') ?? '') === ''
        ? 'DB_USERNAME / DB_PASSWORD'
        : 'DB_MIGRATION_USERNAME / DB_MIGRATION_PASSWORD')
    return failed(
      'database-connection',
      `${label} refused the login for user "${user}": wrong user name or password (${login} in .env).`,
      retryHint(context, 'Change the connection details (or fix the server)'),
    )
  }
  // The rest by its cause (command-failure.ts), reading the `--json` problem code first: exit
  // code 3 is the app's own files or settings, never "unreachable".
  const failure = commandFailure(output, run.code)
  const fix = usefulHint(failure)
  const then = `${fix === undefined ? '' : `${fix.replace(/[.\s]+$/, '')}. `}Full log: ${context.logFile}. Then run: npm run setup`
  if (failure.cause === 'unreachable') {
    return failed(
      'database-connection',
      `node strut migrate:status could not reach ${label} at ${where} (exit code ${run.code}): ${failure.message}`,
      // No raw output: it ends in the framework's generic "report the bug", wrong advice here.
      retryHint(
        context,
        `Start the database server (or change ${failure.keys === undefined ? 'the connection details' : `${failure.keys} in .env`})`,
      ),
    )
  }
  if (failure.cause === 'project') {
    return failed(
      'command-failed',
      `node strut migrate:status stopped on the app's own files or settings (exit code ${run.code}): ${failure.message}`,
      then,
      lastLines(output, 8),
    )
  }
  return failed(
    'command-failed',
    `node strut migrate:status could not use ${label} at ${where} (exit code ${run.code}): ${problem.kind === 'other' ? failure.message : `permission denied for ${problem.what}`}`,
    then,
    lastLines(output, 8),
  )
}

/**
 * The secret values of the database settings, longest first (so a URL is hidden before the
 * password inside it): DB_PASSWORD, DB_URL and the URL's password, raw and decoded.
 */
function databaseSecrets(env: ReadonlyMap<string, string>): string[] {
  const url = env.get('DB_URL') ?? ''
  let urlPassword = ''
  try {
    urlPassword = url === '' ? '' : new URL(url).password
  } catch {
    // An unparsable URL is still hidden as a whole.
  }
  let decoded = urlPassword
  try {
    decoded = decodeURIComponent(urlPassword)
  } catch {
    // A malformed escape: the raw form is hidden.
  }
  const values = [env.get('DB_PASSWORD') ?? '', url, urlPassword, decoded]
  return [...new Set(values.filter((value) => value !== ''))].sort((a, b) => b.length - a.length)
}

/** How many times `compose up` is tried while Docker keeps reporting a taken port. */
export const MAX_PORT_ATTEMPTS = 5

/**
 * A moved port lands 1 to 12 above the taken one, at random. Why random: installers (or test
 * runs) started at the same moment all lose the same port, and with a fixed "+1" they would all
 * race for the same next port again.
 */
const PORT_SPREAD = 12

/** The host ports Docker mode publishes, as `.env` keys. */
const PUBLISHED_PORT_KEYS = ['APP_PORT', 'FORWARD_DB_PORT', 'FORWARD_MAILPIT_PORT'] as const

/**
 * The host ports Docker says are taken, read from its error text ("Bind for 127.0.0.1:3306 failed",
 * "exposing port TCP 127.0.0.1:3306 -> ...", "listen tcp4 127.0.0.1:3306: bind: ..."). Empty when
 * the output names none (then every published port is moved).
 *
 * @example
 * takenPorts('Bind for 127.0.0.1:3306 failed: port is already allocated') // [3306]
 */
export function takenPorts(output: string): number[] {
  const ports = new Set<number>()
  for (const line of output.split(/\r?\n/)) {
    if (!PORT_TAKEN.test(line)) continue
    for (const match of line.matchAll(
      /(?:127\.0\.0\.1|0\.0\.0\.0|\[::1?\]|localhost):(\d{1,5})\b/g,
    )) {
      const port = Number(match[1])
      if (port > 0 && port <= 65535) ports.add(port)
    }
  }
  return [...ports]
}

/** Docker mode: check the tools, then start every service and wait until they are healthy. */
async function startContainers(context: StepContext): Promise<StepOutcome> {
  const problem = await checkDocker(context)
  if (problem !== undefined) return problem
  // A new .env must not start on an earlier project's volumes under the same Compose name
  // (acceptance I-04): claimed once, before the first `up`, so our own volumes never count.
  const leftovers = await claimComposeName(context)
  if (leftovers !== undefined) return leftovers
  writeHostUser(context)
  if (context.options.database === 'sqlite') createSqliteFile(context)
  const started = await upWithPortRetries(context, [])
  if (started !== undefined) return started
  // Acceptance 2026-12-14: `services:up` failed on a port another program had taken, which left
  // the db container "Created" with that binding; the next `up` started it WITHOUT publishing the
  // port, exit 0, so setup said Ready while 127.0.0.1:FORWARD_DB_PORT was another program's
  // database. So every published port is checked, and a container that lost its binding is
  // recreated (through the same port retries, as the port may still be taken).
  const unbound = await unboundServices(context)
  if (unbound.length > 0) {
    context.reporter.warn(
      `Docker started ${unbound.join(', ')} without its published port (left from an earlier failed start); recreating it.`,
    )
    const recreated = await upWithPortRetries(context, ['--force-recreate', ...unbound])
    if (recreated !== undefined) return recreated
    const still = await unboundServices(context)
    if (still.length > 0) {
      return failed(
        'command-failed',
        `Docker runs ${still.join(', ')} without publishing its port on 127.0.0.1.`,
        `Recreate the containers: node strut services:down, then npm run setup  (full log: ${context.logFile})`,
        [],
      )
    }
  }
  return {
    status: 'done',
    message: `Containers running and healthy (${serviceNames(context).join(', ')})`,
  }
}

/**
 * `compose up -d --wait [extra]`. The ports step checked the ports a moment ago, but another
 * program (or another installer started at the same time) can take one before Docker binds it.
 * Each time Docker names a taken port, move just that one to a fresh free port and try again, a
 * few times. Undefined when the containers are up; else the failure to report.
 */
async function upWithPortRetries(
  context: StepContext,
  extra: readonly string[],
): Promise<StepOutcome | undefined> {
  const up = ['up', '-d', '--wait', '--wait-timeout', '180', ...extra]
  let result = await compose(context, up)
  let lastTaken = ''
  for (
    let attempt = 2;
    attempt <= MAX_PORT_ATTEMPTS && result.code !== 0 && PORT_TAKEN.test(result.output);
    attempt += 1
  ) {
    const moved = await movePublishedPorts(context, takenPorts(result.output))
    lastTaken = moved.map((move) => `127.0.0.1:${move.from}`).join(', ')
    for (const move of moved) {
      context.reporter.warn(
        `Port ${move.from} was taken by another program while the containers started; using ${move.to} instead (try ${attempt} of ${MAX_PORT_ATTEMPTS}).`,
      )
    }
    result = await compose(context, up)
  }
  if (result.code !== 0 && PORT_TAKEN.test(result.output)) {
    const named =
      takenPorts(result.output)
        .map((port) => `127.0.0.1:${port}`)
        .join(', ') || lastTaken
    return failed(
      'command-failed',
      `The containers still could not get a free port after ${MAX_PORT_ATTEMPTS} tries (last taken: ${named}).`,
      `Another program keeps taking these ports. Stop it, or set APP_PORT / FORWARD_DB_PORT / FORWARD_MAILPIT_PORT in .env, then run: npm run setup  (full log: ${context.logFile})`,
      lastLines(result.output, 15),
    )
  }
  if (result.code !== 0) {
    return failed(
      'command-failed',
      `The containers did not start (exit code ${result.code}).`,
      `See what they said: docker ${composeArgs(context, 'logs', '--tail', '30').join(' ')}  (full log: ${context.logFile})`,
      lastLines(result.output, 15),
    )
  }
  return undefined
}

/** Each published port: the compose service, its port inside the container, and the .env key. */
function publishedPorts(
  context: StepContext,
): { service: string; containerPort: string; key: (typeof PUBLISHED_PORT_KEYS)[number] }[] {
  const app = envValue(context.directory, 'APP_PORT') ?? ''
  const database = context.options.database
  return [
    { service: 'app', containerPort: app, key: 'APP_PORT' },
    ...(database === 'sqlite'
      ? []
      : [
          {
            service: 'db',
            containerPort: database === 'postgres' ? '5432' : '3306',
            key: 'FORWARD_DB_PORT' as const,
          },
        ]),
    { service: 'mailpit', containerPort: '8025', key: 'FORWARD_MAILPIT_PORT' },
  ]
}

/**
 * The services whose port is not published where `.env` says (`docker compose port` must answer
 * `127.0.0.1:<port>`; a container started without its binding answers "invalid IP:0").
 *
 * @example
 * await unboundServices(context) // ['db'] when the db container lost its 127.0.0.1:3306 binding
 */
export async function unboundServices(context: StepContext): Promise<string[]> {
  const unbound: string[] = []
  for (const port of publishedPorts(context)) {
    const expected = `127.0.0.1:${envValue(context.directory, port.key) ?? ''}`
    const result = await compose(context, ['port', port.service, port.containerPort])
    const answer = result.output.trim().split(/\r?\n/).at(-1)?.trim() ?? ''
    if (result.code !== 0 || answer !== expected) unbound.push(port.service)
  }
  return unbound
}

/**
 * The compose services setup started, in the compose file's order, for the step's message
 * (acceptance 2026-12-14: it said "app, db, mailpit" while a redis container ran too).
 */
function serviceNames(context: StepContext): string[] {
  const extra = serviceContainers(context.options)
  return [
    'app',
    ...(context.options.database === 'sqlite' ? [] : ['db']),
    'mailpit',
    ...(extra.redis ? ['redis'] : []),
    ...(extra.meilisearch ? ['meilisearch'] : []),
  ]
}

/**
 * On Linux the app container runs as the host user (no root-owned files in the project).
 * Docker Desktop on Windows and macOS maps ownership itself, so the image's user 1000 stays.
 */
function writeHostUser(context: StepContext): void {
  if (context.hostUser === undefined) return
  let text = readEnvFile(context.directory)
  text = setEnvValue(text, 'STRUT_UID', String(context.hostUser.uid))
  text = setEnvValue(text, 'STRUT_GID', String(context.hostUser.gid))
  writeEnvFile(context.directory, '.env', text)
}

/** The three checks, cheapest first. Returns a failed outcome, or `undefined` when all pass. */
async function checkDocker(context: StepContext): Promise<StepOutcome | undefined> {
  const run = (args: string[]) =>
    context.spawn({
      command: context.dockerCommand,
      args,
      cwd: context.directory,
      logFile: context.logFile,
    })
  const version = await run(['--version'])
  if (version.notFound || version.code !== 0) {
    return failed(
      'docker-missing',
      'Docker is not installed (the docker command was not found).',
      'Install Docker Desktop (https://docs.docker.com/get-docker/; on Windows use the WSL2 backend), or set up without Docker: your own database server (XAMPP, WAMP, MAMP, Laragon, Postgres.app) or SQLite.',
    )
  }
  const info = await run([...DOCKER_INFO_ARGS])
  if (info.code !== 0) {
    const permission = /permission denied/i.test(info.output)
    return failed(
      'docker-stopped',
      permission
        ? 'Docker is installed, but this user may not use it.'
        : 'Docker is installed but not running.',
      permission
        ? 'Add yourself to the docker group (sudo usermod -aG docker $USER), log out and in, then choose Retry.'
        : 'Start Docker Desktop, wait until it says "running", then choose Retry.',
      lastLines(info.output, 3),
    )
  }
  if (runsWindowsContainers(info.output)) {
    return failed(
      'docker-stopped',
      'Docker is running Windows containers, but the app needs Linux containers.',
      'In Docker Desktop, choose "Switch to Linux containers..." (tray icon menu), then choose Retry. Without Docker Desktop (Windows Server), set up without Docker: your own database server or SQLite.',
    )
  }
  const composeVersion = await run(['compose', 'version'])
  if (composeVersion.code !== 0) {
    return failed(
      'command-failed',
      'Docker Compose v2 is missing (docker compose version failed).',
      'Update Docker Desktop, or install the Compose plugin, then choose Retry.',
      lastLines(composeVersion.output, 3),
    )
  }
  return undefined
}

/**
 * Move the published ports Docker named (or all of them when it named none) to a fresh free port
 * a random 1 to 12 above, write `.env`, and return what moved.
 */
async function movePublishedPorts(
  context: StepContext,
  taken: readonly number[],
): Promise<{ from: number; to: number }[]> {
  let text = readEnvFile(context.directory)
  const env = parseEnv(text)
  const current = PUBLISHED_PORT_KEYS.map((key) => ({
    key,
    from: Number(env.get(key) ?? 0),
  })).filter((entry) => entry.from > 0)
  const named = current.filter((entry) => taken.includes(entry.from))
  const toMove = named.length > 0 ? named : current
  const inUse = new Set(current.map((entry) => entry.from))
  const random = context.random ?? Math.random
  const moved: { from: number; to: number }[] = []
  for (const { key, from } of toMove) {
    const start = from + 1 + Math.floor(random() * PORT_SPREAD)
    // Never hand out a port another key of this project already uses.
    const to = await pickFreePort(
      start,
      async (port) => !inUse.has(port) && (await context.isPortFree(port)),
    )
    inUse.add(to)
    text = setEnvValue(text, key, String(to))
    if (key === 'APP_PORT') text = setEnvValue(text, 'APP_URL', `http://localhost:${to}`)
    moved.push({ from, to })
  }
  writeEnvFile(context.directory, '.env', text)
  return moved
}
