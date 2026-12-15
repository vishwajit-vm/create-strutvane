#!/usr/bin/env node
// The Strutvane command line for this project. Run: node strut <command>   (node strut list)
//
// Why a plain file run by node: no npm shim, no PowerShell execution policy, and no "--" needed
// before flags (npm run would swallow them). It works the same in PowerShell, cmd, bash and zsh.
//
// What this file does itself, and what it hands on:
// - `setup` finishes or repeats the installer's setup (always on this computer);
// - Docker mode (strutvane.json says "docker": true, unless .strutvane/local/env.json overrides
//   it for this computer): like Laravel Sail, every other command runs inside the app container.
//   On this computer it forwards `node strut <cmd>` to `docker compose exec app node strut <cmd>`;
//   inside the container (STRUTVANE_IN_CONTAINER=1) it runs the command itself. `services:*` and
//   `db:shell` talk to the containers from this computer. A `--password-env NAME` style flag copies
//   exactly that variable into the container; `dev` / `start` first stop a server left running
//   there from a closed terminal;
// - several projects on one computer (create-strutvane issue #20): every docker call names this
//   project (`-p COMPOSE_PROJECT_NAME`) and refuses a name another project folder's containers
//   use; `services:up`, `dev` and `start` check every published port first and move a taken one
//   to a free port (saved in .env, printed); a second `dev` replaces only the server, never a
//   container; `services:destroy` removes this project's containers, volumes and network only;
// - the Sail-style pass-throughs `node strut npm|npx|node <args>` and `node strut shell`;
// - everything else is a framework command: it runs the `strutvane` program of the installed
//   @strutvane/framework (migrate, make:*, dev, list, ...). Arguments are passed as they are, with
//   no shell in between, and the exit code comes back to you.
//
// From strutvane-skeleton (template/strut.js). You may change it; `npm run setup` never overwrites it.
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { createConnection, createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { delimiter, dirname, extname, isAbsolute, join, resolve } from 'node:path'
import { parseEnv } from 'node:util'

const root = import.meta.dirname
const argv = process.argv.slice(2)
// `node strut` alone lists the commands; `help` is an alias of `list` (decision #13).
const command = argv[0] === undefined || argv[0] === 'help' ? 'list' : argv[0]
const args = argv[0] === 'help' ? ['list', ...argv.slice(1)] : argv.length === 0 ? ['list'] : argv

/** Read a JSON file of the project, or undefined when it is missing or damaged. */
function readJson(relative) {
  try {
    return JSON.parse(readFileSync(join(root, relative), 'utf8'))
  } catch {
    return undefined
  }
}

/** Print a friendly message and stop with an exit code. */
function stop(message, code = 1) {
  process.stderr.write(`${message}\n`)
  process.exit(code)
}

/** Does stdin and stdout belong to a terminal (someone can answer a question)? */
const interactive = process.stdin.isTTY === true && process.stdout.isTTY === true

/**
 * Find a program on PATH. Only absolute PATH entries count (never the current folder), and on
 * Windows only .exe/.com files (a .cmd/.bat shim would hand our arguments to cmd.exe).
 */
function onPath(name) {
  const extensions = process.platform === 'win32' && extname(name) === '' ? ['.exe', '.com'] : ['']
  for (const folder of (process.env.PATH ?? '').split(delimiter)) {
    const clean = folder.replace(/^"|"$/g, '')
    if (clean === '' || !isAbsolute(clean)) continue
    for (const extension of extensions) {
      const candidate = join(clean, name + extension)
      try {
        if (statSync(candidate).isFile()) return candidate
      } catch {}
    }
  }
  return undefined
}

/**
 * The docker program. STRUT_CONTAINER_CLI may name another binary (Podman, say), or, for tests, a
 * .js file run with node.
 */
function dockerCommand() {
  const wanted = process.env.STRUT_CONTAINER_CLI || 'docker'
  if (/\.[cm]?js$/.test(wanted)) return [process.execPath, wanted]
  if (/[/\\]/.test(wanted)) return [wanted]
  const found = onPath(wanted)
  if (found !== undefined) return [found]
  return stop(
    'Docker was not found. Install Docker Desktop (https://docs.docker.com/get-docker/), or run without Docker.',
  )
}

/**
 * The environment every docker call gets: this one, without Docker Desktop's "What's next" hints
 * (an advert printed after some commands, e.g. when a replaced `npm run dev` ends; issue #20).
 */
const DOCKER_ENV = { ...process.env, DOCKER_CLI_HINTS: 'false' }

/** This project's .env as an object (empty when there is none). */
function readEnv() {
  return existsSync(join(root, '.env')) ? parseEnv(readFileSync(join(root, '.env'), 'utf8')) : {}
}

/** The label Compose puts on every container, volume and network it creates. */
const PROJECT_LABEL = 'com.docker.compose.project'

/** The folder Compose records as a container's project folder: where docker/compose.yaml is. */
const COMPOSE_FOLDER = join(root, 'docker')

/** The Docker name of this project (`docker compose -p`), from .env. */
function projectName() {
  const project = readEnv().COMPOSE_PROJECT_NAME
  if (!project) stop('COMPOSE_PROJECT_NAME is missing in .env. Run: npm run setup')
  return project
}

/**
 * A docker `--format` template. Written with [[ ]] here and turned into Go's double braces when
 * run, because the installer renders this folder's files and treats double braces as its own
 * placeholders.
 */
function goTemplate(text) {
  return text.replaceAll('[[', '{'.repeat(2)).replaceAll(']]', '}'.repeat(2))
}

/** Run a plain docker command (not compose), output captured. */
function docker(dockerArgs) {
  const [program, ...prefix] = dockerCommand()
  const result = spawnSync(program, [...prefix, ...dockerArgs], {
    stdio: 'pipe',
    encoding: 'utf8',
    env: DOCKER_ENV,
    windowsHide: true,
  })
  if (result.error) stop(`Docker could not start: ${result.error.message}. Is Docker running?`)
  return result
}

/** The `docker compose` arguments for this project: always -p, so other projects are never touched. */
function composeArgs(project, rest) {
  return [
    'compose',
    '-p',
    project,
    '--env-file',
    join(root, '.env'),
    '-f',
    join(COMPOSE_FOLDER, 'compose.yaml'),
    ...rest,
  ]
}

/** Run docker compose for this project, after checking the name is this folder's own. */
function compose(rest, options = {}) {
  const project = ownProject()
  const [program, ...prefix] = dockerCommand()
  const result = spawnSync(program, [...prefix, ...composeArgs(project, rest)], {
    stdio: options.capture ? 'pipe' : 'inherit',
    encoding: 'utf8',
    env: DOCKER_ENV,
    windowsHide: true,
  })
  if (result.error) stop(`Docker could not start: ${result.error.message}. Is Docker running?`)
  return result
}

/** A path as Docker labels compare on this OS (Windows paths ignore case). */
function samePath(a, b) {
  const clean = (path) => resolve(path).replace(/[\\/]+$/, '')
  return process.platform === 'win32'
    ? clean(a).toLowerCase() === clean(b).toLowerCase()
    : clean(a) === clean(b)
}

/**
 * The host ports a container publishes, from `docker ps`'s Ports column
 * ("127.0.0.1:3000->3000/tcp, ...").
 */
function publishedHostPorts(column) {
  return [...String(column).matchAll(/:(\d{1,5})->/g)].map((match) => Number(match[1]))
}

/**
 * Every container Docker holds under this project's name, with its service, state, project folder
 * and published host ports. One `docker ps`; it also tells whether Docker answers at all.
 */
function projectContainers(project) {
  const result = docker([
    'ps',
    '-a',
    '--no-trunc',
    '--filter',
    `label=${PROJECT_LABEL}=${project}`,
    '--format',
    goTemplate(
      `[[.Names]]\t[[.Label "com.docker.compose.service"]]\t[[.State]]\t[[.Label "${PROJECT_LABEL}.working_dir"]]\t[[.Ports]]`,
    ),
  ])
  if (result.status !== 0) {
    stop(
      `Docker is not answering (${String(result.stderr).trim()}). Start Docker Desktop, then run the command again.`,
    )
  }
  return String(result.stdout)
    .split(/\r?\n/)
    .filter((line) => line.trim() !== '')
    .map((line) => {
      const [name = '', service = '', state = '', folder = '', ports = ''] = line.split('\t')
      return { name, service, state, folder, ports: publishedHostPorts(ports) }
    })
}

/**
 * Short, stable hash of this folder's absolute path: the same as create-strutvane's
 * `uniqueComposeName` (test vectors in both repositories), so a suggested name matches the one a
 * new project would get.
 */
function folderHash(folder) {
  const path = process.platform === 'win32' ? resolve(folder).toLowerCase() : resolve(folder)
  return createHash('sha256').update(path).digest('hex').slice(0, 6)
}

let ownProjectChecked = ''

/**
 * Containers recorded for another folder than this one (`com.docker.compose.project.working_dir`).
 * Containers without that label (made by hand) count as this project's.
 */
function foreignContainers(containers) {
  return containers.filter(
    (container) => container.folder !== '' && !samePath(container.folder, COMPOSE_FOLDER),
  )
}

/**
 * Is that folder still a Docker-mode project (its compose file is there)? When it is gone, the
 * containers can only be this project's from before it was moved or renamed: nobody else can lose
 * anything when this project takes them back (they are recreated for this folder).
 */
function folderStillThere(folder) {
  return existsSync(join(folder, 'compose.yaml'))
}

/**
 * The project's Docker name, refusing one that another project folder's containers already use
 * (issue #20). Two folders with the same Docker name (two copies named "shop", or a project made
 * before names were unique) would share containers: `node strut migrate` here would run in the
 * other project's container, and `services:up` would recreate it with this folder's files.
 * Containers of a folder that no longer exists (this project, moved) are taken back instead.
 */
function ownProject(containers) {
  const project = projectName()
  if (ownProjectChecked === project && containers === undefined) return project
  const others = foreignContainers(containers ?? projectContainers(project)).filter((container) =>
    folderStillThere(container.folder),
  )
  if (others.length > 0) {
    const folder = dirname(others[0].folder)
    const suggestion = `${project.replace(/-[0-9a-f]{6}$/, '')}-${folderHash(root)}`
    stop(
      [
        `The Docker name "${project}" (COMPOSE_PROJECT_NAME in .env) is already used by another project folder: ${folder}`,
        `  its containers: ${others.map((container) => container.name).join(', ')}`,
        'Nothing was run, so that project is untouched. Give this project its own name: set',
        `  COMPOSE_PROJECT_NAME=${suggestion}`,
        'in .env, then run: npm run setup   (it creates this project’s own containers, packages and database)',
      ].join('\n'),
    )
  }
  ownProjectChecked = project
  return project
}

/** Fail with the fix when a service is not running. */
function requireRunning(service) {
  const project = projectName()
  const containers = projectContainers(project)
  ownProject(containers)
  const moved = foreignContainers(containers)
  if (moved.length > 0) {
    // They still mount the old folder: a command run there would not see this folder's files.
    stop(
      `This project's containers were made in ${dirname(moved[0].folder)}, which no longer exists (the project was moved or renamed). Recreate them for this folder (your database is kept): node strut services:up`,
    )
  }
  const running = containers.some(
    (container) => container.service === service && container.state === 'running',
  )
  if (!running) {
    stop(`The ${service} container is not running. Start it with: node strut services:up`)
  }
}

/** Docker's words for "this host port is taken" (Linux engine, Docker Desktop, Windows). */
const PORT_TAKEN =
  /port is already allocated|address already in use|only one usage of each socket address|ports are not available/i

/** The host ports Docker's error text names ("Bind for 127.0.0.1:3306 failed: ..."). */
function takenPortsIn(output) {
  const ports = new Set()
  for (const line of String(output).split(/\r?\n/)) {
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

/** Does something accept connections on 127.0.0.1:port? Gives up after 300 ms. */
function somethingListens(port) {
  return new Promise((done) => {
    const socket = createConnection({ host: '127.0.0.1', port })
    const finish = (listening) => {
      socket.destroy()
      done(listening)
    }
    socket.setTimeout(300, () => finish(false))
    socket.once('connect', () => finish(true))
    socket.once('error', () => finish(false))
  })
}

/** Can this process listen on 127.0.0.1:port? The test server is closed at once. */
function canListen(port) {
  return new Promise((done) => {
    const server = createServer()
    server.once('error', () => done(false))
    server.listen({ host: '127.0.0.1', port, exclusive: true }, () =>
      server.close(() => done(true)),
    )
  })
}

/**
 * Is 127.0.0.1:port free? Both checks, like create-strutvane's: on Windows a listen can succeed
 * while another program listens on 0.0.0.0, so a connect attempt runs first.
 */
async function isPortFree(port) {
  return !(await somethingListens(port)) && (await canListen(port))
}

/** How far from the wanted port a free one is searched. */
const PORT_TRIES = 50

/** The first free port above `from`, skipping `avoid` (ports this project already uses). */
async function nextFreePort(from, avoid) {
  for (let port = from + 1; port <= Math.min(from + PORT_TRIES, 65535); port += 1) {
    if (!avoid.has(port) && (await isPortFree(port))) return port
  }
  return undefined
}

/**
 * Set keys in .env in place (other lines, comments and line endings kept), through a temporary
 * file and a rename, so an interrupted write never leaves half a .env.
 */
function setEnvValues(changes) {
  const file = join(root, '.env')
  let text = readFileSync(file, 'utf8')
  for (const [key, value] of Object.entries(changes)) {
    const line = new RegExp(`^${key}=.*$`, 'm')
    if (line.test(text)) text = text.replace(line, `${key}=${value}`)
    else text = `${text}${text === '' || text.endsWith('\n') ? '' : '\n'}${key}=${value}\n`
  }
  const temporary = `${file}.${process.pid}.tmp`
  writeFileSync(temporary, text, { mode: 0o600 })
  renameSync(temporary, file)
}

/**
 * The .env key that holds a service's published port: APP_PORT for the app, else
 * FORWARD_<SERVICE>_PORT (FORWARD_DB_PORT, FORWARD_MAILPIT_PORT, ...), the names the generated
 * compose file reads.
 */
function portKey(service) {
  return service === 'app'
    ? 'APP_PORT'
    : `FORWARD_${service.toUpperCase().replace(/[^A-Z0-9]/g, '_')}_PORT`
}

/**
 * Every port the compose file publishes on this computer, per service, as Compose reads it with
 * this .env (`docker compose config`). A compose file Compose cannot read stops here, with its
 * own message (it names the missing .env key).
 */
function publishedPorts() {
  const result = compose(['config', '--format', 'json'], { capture: true })
  let config
  try {
    config = result.status === 0 ? JSON.parse(String(result.stdout)) : undefined
  } catch {}
  if (config === undefined) {
    stop(
      `Docker Compose could not read docker/compose.yaml with this .env:\n${String(result.stderr).trim()}\nFix the value it names in .env (npm run setup fills in missing ones), then run the command again.`,
    )
  }
  const services = Object.keys(config.services ?? {})
  const ports = []
  for (const service of services) {
    for (const entry of config.services[service].ports ?? []) {
      const port = Number(entry?.published)
      if (Number.isInteger(port) && port > 0) ports.push({ service, port, key: portKey(service) })
    }
  }
  return { services, ports }
}

/**
 * Move a published port another program took to the next free one, save it in .env and say so.
 * The app's port also moves APP_URL, when APP_URL points at this computer on the old port.
 */
async function movePort(entry, avoid, env) {
  const port = await nextFreePort(entry.port, avoid)
  if (port === undefined) {
    stop(
      `Port ${entry.port} (${entry.service}) is in use by another program, and so are the next ${PORT_TRIES}. Stop the program that holds them, or set ${entry.key} in .env to a free port, then run the command again.`,
    )
  }
  const changes = { [entry.key]: String(port) }
  const url = /^(https?:\/\/(?:localhost|127\.0\.0\.1))(?::(\d+))?(\/.*)?$/.exec(env.APP_URL ?? '')
  if (entry.key === 'APP_PORT' && url !== null && Number(url[2] ?? 80) === entry.port) {
    changes.APP_URL = `${url[1]}:${port}${url[3] ?? ''}`
  }
  setEnvValues(changes)
  avoid.add(port)
  process.stderr.write(
    `Port ${entry.port} (${entry.service}) is in use by another program, so this project now uses ${port}: saved as ${Object.entries(
      changes,
    )
      .map(([key, value]) => `${key}=${value}`)
      .join(', ')} in .env.\n`,
  )
  return port
}

/** Run `docker compose <args>` with its output shown, except Docker's raw "port taken" lines. */
function composeShown(rest) {
  const project = ownProject()
  const [program, ...prefix] = dockerCommand()
  return new Promise((done) => {
    const child = spawn(program, [...prefix, ...composeArgs(project, rest)], {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: DOCKER_ENV,
      windowsHide: true,
    })
    let output = ''
    const relay = (target) => {
      let partial = ''
      return (chunk) => {
        const lines = (partial + chunk.toString()).split(/\r?\n/)
        partial = lines.pop() ?? ''
        for (const line of lines) {
          output += `${line}\n`
          if (!PORT_TAKEN.test(line)) target.write(`${line}\n`)
        }
      }
    }
    child.stdout.on('data', relay(process.stdout))
    child.stderr.on('data', relay(process.stderr))
    child.once('error', (error) =>
      stop(`Docker could not start: ${error.message}. Is Docker running?`),
    )
    child.once('close', (code) => done({ status: code ?? 1, output }))
  })
}

/** How often `services:up` moves a port that was taken while the containers started. */
const UP_ATTEMPTS = 4

/**
 * Start this project's containers that are not running, after checking every port they publish
 * (issue #20): at `services:up` and before every `dev` / `start`, because another project may
 * have taken a port since the last start. A taken port moves to a free one (saved in .env and
 * printed); Docker's raw "port is already allocated" is never the answer.
 *
 * Containers that already run are left alone: a second `npm run dev` never restarts the database
 * or Mailpit. Only a running container that does not publish the port .env asks for (.env was
 * edited, or an earlier start lost the binding) is recreated, and only that one.
 *
 * Returns true when it started or changed something.
 */
async function ensureServices() {
  const project = projectName()
  const containers = projectContainers(project)
  ownProject(containers)
  const { services, ports } = publishedPorts()
  const runningService = (service) =>
    containers.some((container) => container.service === service && container.state === 'running')
  const publishes = (service, port) =>
    containers.some(
      (container) =>
        container.service === service &&
        container.state === 'running' &&
        container.ports.includes(port),
    )
  const env = readEnv()
  const avoid = new Set(ports.map((entry) => entry.port))
  let changed = false
  for (const entry of ports) {
    if (publishes(entry.service, entry.port)) continue
    if (!(await isPortFree(entry.port))) {
      entry.port = await movePort(entry, avoid, env)
      changed = true
    }
  }
  const stale = ports.some(
    (entry) => runningService(entry.service) && !publishes(entry.service, entry.port),
  )
  const missing = services.filter((service) => !runningService(service))
  // Containers made for this project's old folder (moved or renamed) still mount that folder:
  // recreate them all, once, for this one. Named volumes (the database) are kept.
  const moved = foreignContainers(containers).length > 0
  if (moved) {
    process.stderr.write(
      `This project's containers were made in ${dirname(foreignContainers(containers)[0].folder)}, which no longer exists: recreating them for this folder (volumes and the database are kept).\n`,
    )
  }
  if (!changed && !stale && !moved && missing.length === 0) return false
  const base = ['up', '-d', '--wait', '--wait-timeout', '180']
  const up = moved ? [...base, '--force-recreate'] : base
  for (let attempt = 1; ; attempt += 1) {
    let result = await composeShown(up)
    if (result.status === 0) {
      // Compose recreates a container whose settings changed, but not one that merely lost its
      // published port (an earlier start failed on a taken port): recreate exactly those.
      const now = projectContainers(project)
      const unbound = [
        ...new Set(
          ports
            .filter(
              (entry) =>
                !now.some(
                  (container) =>
                    container.service === entry.service &&
                    container.state === 'running' &&
                    container.ports.includes(entry.port),
                ),
            )
            .map((entry) => entry.service),
        ),
      ]
      if (unbound.length === 0) return true
      result = await composeShown([...base, '--no-deps', '--force-recreate', ...unbound])
      if (result.status === 0) return true
    }
    const taken = takenPortsIn(result.output)
    if (taken.length === 0) {
      stop(
        `The containers did not start (docker compose exit code ${result.status}). See what they said above, or: node strut services:logs`,
      )
    }
    const entries = ports.filter((entry) => taken.includes(entry.port))
    if (attempt >= UP_ATTEMPTS || entries.length === 0) {
      stop(
        `Port ${taken.join(', ')} is taken by another program each time the containers start. Stop that program, or set ${entries.map((entry) => entry.key).join(' / ') || 'the port'} in .env to a free port, then run: node strut services:up`,
      )
    }
    for (const entry of entries) entry.port = await movePort(entry, avoid, readEnv())
  }
}

/** One line with where everything is on this computer. */
function printPorts() {
  const env = readEnv()
  const { ports } = publishedPorts()
  const parts = ports.map((entry) =>
    entry.service === 'app'
      ? `app ${env.APP_URL ?? `http://localhost:${entry.port}`}`
      : entry.service === 'mailpit'
        ? `Mailpit inbox http://localhost:${entry.port}`
        : `${entry.service} 127.0.0.1:${entry.port}`,
  )
  process.stdout.write(`Services of ${projectName()} are running: ${parts.join(', ')}\n`)
}

/**
 * Run a program inside a running container. `inner` is handed to `docker compose exec` as
 * separate arguments: no shell on our side, so `a&b` or `$(x)` arrive as plain text.
 * `envNames` are variables of this computer to copy into the container: only their NAMES go on
 * the command line (`-e NAME`), and docker reads each value from our environment.
 */
function execIn(service, inner, envNames = []) {
  requireRunning(service)
  // -T (no terminal) when our output is not a terminal, e.g. in CI or when piped.
  const tty = interactive ? [] : ['-T']
  const env = envNames.flatMap((name) => ['-e', name])
  return compose(['exec', ...tty, ...env, service, ...inner]).status ?? 1
}

/**
 * Flags whose value is the NAME of an environment variable the command reads, so a secret never
 * has to be typed on a command line: `auth:user:password <email> --password-env ADMIN_PASSWORD`.
 * Any `--<word>-env` flag counts (not the framework's own `--env <name>`, which picks a .env file).
 */
const ENV_NAME_FLAG = /^--[a-z][a-z0-9]*(-[a-z0-9]+)*-env$/

/** A variable name docker and every shell accept. */
const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/

/**
 * Names the container needs for itself: copying this computer's value in would break the command
 * (a Windows PATH inside Linux) or change how node runs.
 */
const CONTAINER_OWN_NAME =
  /^(PATH|HOME|SHELL|PWD|USER|HOSTNAME|NODE_OPTIONS|NODE_PATH|LD_\w*|STRUTVANE_\w*)$/i

/**
 * The variables a forwarded command names through a `--<word>-env` flag (acceptance D-01: in
 * Docker mode the variable lives on this computer, and the container never saw it). Exactly those
 * names are forwarded, never the whole environment. A value that is not a variable name stops
 * here, without being printed: it may be the secret itself, typed by mistake.
 */
function envNamesToForward(commandArgs) {
  const names = []
  for (let index = 0; index < commandArgs.length; index += 1) {
    const arg = commandArgs[index]
    if (arg === '--') break
    const equals = arg.indexOf('=')
    const flag = equals === -1 ? arg : arg.slice(0, equals)
    if (!ENV_NAME_FLAG.test(flag)) continue
    if (equals === -1) index += 1
    const name = equals === -1 ? commandArgs[index] : arg.slice(equals + 1)
    // No value at all: nothing to forward; the command itself says what is missing.
    if (name === undefined) continue
    if (!ENV_NAME.test(name)) {
      stop(
        `${flag} takes the NAME of an environment variable (letters, digits and _, not starting with a digit), not the value itself. Example: set ADMIN_PASSWORD in this terminal, then add ${flag} ADMIN_PASSWORD. Nothing was run.`,
      )
    }
    if (CONTAINER_OWN_NAME.test(name)) {
      stop(
        `${flag} cannot name ${name.toUpperCase()}: the app container needs its own value. Use another name, such as ADMIN_PASSWORD. Nothing was run.`,
      )
    }
    if (!names.includes(name)) names.push(name)
  }
  return names
}

/** Sail-style pass-throughs. */
const PASS_THROUGH = new Set(['npm', 'npx', 'node', 'shell'])

/**
 * Inside the container: a fixed script (no user input in it) that prefers bash and falls back to
 * sh, because slim images often have no bash.
 */
const CONTAINER_SHELL = [
  'sh',
  '-c',
  'if command -v bash >/dev/null 2>&1; then exec bash; else exec sh; fi',
]

/**
 * The database shell in Docker mode: fixed scripts that read the login from the database
 * container's own environment, so no password ever appears on a command line.
 *
 * PostgreSQL (acceptance D-09: psql fell back to the OS user "root", because the compose file sets
 * neither POSTGRES_USER nor POSTGRES_DB): the login is named explicitly. It is the database owner
 * from .env (DB_MIGRATION_USERNAME / DB_MIGRATION_PASSWORD, which the compose file hands the
 * container as STRUT_DB_OWNER / STRUT_DB_OWNER_PASSWORD), on the dev database DB_DATABASE
 * (STRUT_DB_NAME): it owns every table, so the shell sees what migrations made. The runtime role
 * (DB_USERNAME) would see no tenant rows (row-level security fails closed without a tenant).
 * A compose file without those keys falls back to the image's superuser (POSTGRES_USER, default
 * "postgres") and PGDATABASE.
 */
const DB_SHELL = {
  mysql: ['sh', '-c', 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql -uroot "$MYSQL_DATABASE"'],
  pgsql: [
    'sh',
    '-c',
    // biome-ignore lint/suspicious/noTemplateCurlyInString: shell parameter defaults, not a JS template
    'u="${STRUT_DB_OWNER:-$POSTGRES_USER}"; d="${STRUT_DB_NAME:-$PGDATABASE}"; PGPASSWORD="$STRUT_DB_OWNER_PASSWORD" exec psql -U "${u:-postgres}" -d "${d:-postgres}"',
  ],
}

/** npm's or npx's JS entry next to this node (Windows: node_modules; Linux/macOS: ../lib/node_modules). */
function npmEntry(tool) {
  const file = tool === 'npx' ? 'npx-cli.js' : 'npm-cli.js'
  // Under `npm run`, npm says where it is.
  const fromNpm = process.env.npm_execpath
  if (tool === 'npm' && fromNpm && /npm-cli\.js$/.test(fromNpm) && existsSync(fromNpm)) {
    return fromNpm
  }
  const home = dirname(process.execPath)
  const candidates = [
    join(home, 'node_modules', 'npm', 'bin', file),
    join(home, '..', 'lib', 'node_modules', 'npm', 'bin', file),
  ]
  return candidates.find((candidate) => existsSync(candidate))
}

/** Run a program here and return its exit code. Never through a shell. */
function run(program, programArgs) {
  const result = spawnSync(program, programArgs, { cwd: root, stdio: 'inherit', windowsHide: true })
  if (result.error) stop(`${program} could not start: ${result.error.message}`)
  return result.status ?? 1
}

/** Run a pass-through here (host mode, or already inside the container). */
function runHere(tool, toolArgs) {
  if (tool === 'node') return run(process.execPath, toolArgs)
  if (tool === 'shell') {
    const shell =
      process.platform === 'win32'
        ? (process.env.ComSpec ?? 'cmd.exe')
        : (process.env.SHELL ?? 'sh')
    return run(shell, [])
  }
  const entry = npmEntry(tool)
  // Without the JS entry, only a POSIX system can start npm by name without a shell (Windows
  // would need npm.cmd, which means cmd.exe parsing our arguments).
  if (entry === undefined && process.platform === 'win32') {
    stop(`${tool} was not found next to node (${process.execPath}).`)
  }
  return entry === undefined ? run(tool, toolArgs) : run(process.execPath, [entry, ...toolArgs])
}

/**
 * `node strut setup`: finish or repeat setup by resuming the installer, on this computer.
 * - The installer that made this copy left its command in .strutvane/local/setup.json; it is used
 *   while it still exists.
 * - Otherwise (a fresh clone, or a cleaned npm cache) the installer version recorded in the
 *   committed strutvane.json runs through `npm exec`, which works from strutvane.json alone.
 */
function setup() {
  const state = readJson('.strutvane/local/setup.json')
  const saved = Array.isArray(state?.resumeWith) ? state.resumeWith : []
  if (saved.length >= 2 && saved.slice(0, 2).every((part) => existsSync(part))) {
    const [program, ...rest] = saved
    return run(program, [...rest, root])
  }
  const manifest = readJson('strutvane.json')
  const version = /^create-strutvane (\S+)$/.exec(String(manifest?.createdWith ?? ''))?.[1]
  if (!version || !/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) {
    stop(
      'strutvane.json does not say which create-strutvane made this project, so setup cannot resume. Restore strutvane.json from git.',
    )
  }
  const npm = npmEntry('npm')
  if (npm === undefined) stop(`npm was not found next to node (${process.execPath}).`)
  return run(process.execPath, [
    npm,
    'exec',
    '--yes',
    `--package=create-strutvane@${version}`,
    '--',
    'create-strutvane',
    '--resume',
    root,
  ])
}

/** `services:down --volumes` deletes the database: confirm first (decision #6). */
function confirmVolumes() {
  if (argv.includes('--force')) return
  if (!interactive) {
    stop(
      'services:down --volumes deletes your local database and its data. Add --force to confirm.',
    )
  }
  process.stdout.write(
    'This deletes the local database and every row in it. Type the project name to confirm: ',
  )
  const name = readJson('strutvane.json')?.answers?.name ?? ''
  const typed = typedLine()
  if (typed === '' || typed !== name) stop('Not confirmed: nothing was deleted.')
}

/** One line typed in the terminal (this file runs synchronously, so a plain read). */
function typedLine() {
  const buffer = Buffer.alloc(256)
  try {
    const length = readSync(0, buffer)
    return buffer.subarray(0, length).toString('utf8').trim()
  } catch {
    return ''
  }
}

/** Names from docker's output, one per line, blanks and duplicates dropped, sorted. */
function lines(output) {
  return [
    ...new Set(
      String(output)
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line !== ''),
    ),
  ].sort()
}

/** A docker listing that must answer: Docker's silence is never read as "nothing there". */
function listed(dockerArgs) {
  const result = docker(dockerArgs)
  if (result.status !== 0) {
    stop(
      `Docker did not answer docker ${dockerArgs.slice(0, 2).join(' ')} (${String(result.stderr).trim()}). Start Docker Desktop, then run the command again. Nothing was deleted.`,
    )
  }
  return lines(result.stdout)
}

/** Docker's name for an anonymous volume: 64 hex digits. */
const ANONYMOUS_VOLUME = /^[0-9a-f]{64}$/

/**
 * The named volumes docker/compose.yaml declares (`<project>_db-data`, ...) that exist, even
 * without Compose's labels (made by an older Compose, or by hand). Exact names only. Empty when
 * the compose file cannot be read: the labelled ones are still found.
 */
function declaredVolumes() {
  if (!existsSync(join(COMPOSE_FOLDER, 'compose.yaml'))) return []
  const result = compose(['config', '--format', 'json'], { capture: true })
  let names = []
  try {
    const config = JSON.parse(String(result.stdout))
    // An external volume is not the project's own: it is never removed.
    names = Object.values(config.volumes ?? {})
      .filter((volume) => volume?.external !== true)
      .map((volume) => volume?.name)
      .filter((name) => typeof name === 'string' && name !== '')
  } catch {
    return []
  }
  if (names.length === 0) return []
  // `volume inspect` prints the ones that exist (and fails for the rest, which is fine here).
  const found = new Set(
    lines(docker(['volume', 'inspect', '--format', goTemplate('[[.Name]]'), ...names]).stdout),
  )
  return names.filter((name) => found.has(name))
}

/**
 * Everything Docker holds for this project: its containers, every volume they mount (named and
 * anonymous), every volume and network labelled with its Docker name. Exact matches only: the
 * label filter compares the whole name, so "shop" never matches "shop-2".
 */
function projectObjects(project, containers) {
  const label = `label=${PROJECT_LABEL}=${project}`
  const names = containers.map((container) => container.name)
  // A mounted volume is this project's when it is anonymous (Docker's 64-hex name: it belongs to
  // the container) or carries this project's prefix. Never another project's named volume, even
  // if someone mounted one by hand.
  const mounted =
    names.length === 0
      ? []
      : listed([
          'inspect',
          '--format',
          goTemplate('[[range .Mounts]][[if eq .Type "volume"]][[.Name]][["\\n"]][[end]][[end]]'),
          ...names,
        ]).filter((volume) => ANONYMOUS_VOLUME.test(volume) || volume.startsWith(`${project}_`))
  return {
    containers: [...names].sort(),
    volumes: [
      ...new Set([
        ...listed(['volume', 'ls', '--filter', label, '--format', goTemplate('[[.Name]]')]),
        ...mounted,
        ...declaredVolumes(),
      ]),
    ].sort(),
    networks: listed(['network', 'ls', '--filter', label, '--format', goTemplate('[[.Name]]')]),
  }
}

/** The objects in words, one line per kind. */
function describeObjects(objects) {
  return [
    ...(objects.containers.length > 0 ? [`  containers: ${objects.containers.join(', ')}`] : []),
    ...(objects.volumes.length > 0 ? [`  volumes:    ${objects.volumes.join(', ')}`] : []),
    ...(objects.networks.length > 0 ? [`  networks:   ${objects.networks.join(', ')}`] : []),
  ]
}

/**
 * `node strut services:destroy [--yes]`: remove this project's Docker data (issue #20): its
 * containers, volumes (the local database too) and network, and nothing else. It lists exactly
 * what it removes and asks first (type the Docker name; `--yes` for scripts). Containers of
 * another project folder under the same name are refused (see ownProject). Project files,
 * docker/compose.yaml and .env stay; `npm run setup` starts again from an empty database.
 */
function destroyServices() {
  const project = projectName()
  const containers = projectContainers(project)
  ownProject(containers)
  const objects = projectObjects(project, containers)
  const found = describeObjects(objects)
  if (found.length === 0) {
    process.stdout.write(`Docker holds nothing for ${project}: nothing to remove.\n`)
    return 0
  }
  process.stdout.write(
    [
      `This removes everything Docker holds for ${project} (this project, ${root}):`,
      ...found,
      'The volumes hold your local database and installed packages: their data cannot be recovered.',
      'Your project files, .env and docker/compose.yaml are not touched. Other projects are not touched.',
      '',
    ].join('\n'),
  )
  if (!argv.includes('--yes') && !argv.includes('--force')) {
    if (!interactive) {
      stop(`Nothing was removed. To confirm without a question: node strut services:destroy --yes`)
    }
    process.stdout.write(`Type ${project} to confirm: `)
    if (typedLine() !== project) stop('Not confirmed: nothing was removed.')
  }
  const failures = []
  const remove = (removeArgs, names) => {
    if (names.length === 0) return
    const result = docker([...removeArgs, ...names])
    if (result.status !== 0) failures.push(String(result.stderr).trim())
  }
  // Containers first (with -v, so a volume only they used goes too): a volume in use cannot go.
  remove(['rm', '-f', '-v'], objects.containers)
  remove(['volume', 'rm'], objects.volumes)
  remove(['network', 'rm'], objects.networks)
  const left = describeObjects(projectObjects(project, projectContainers(project)))
  if (left.length > 0) {
    stop(
      [
        `Some of ${project}'s Docker data could not be removed:`,
        ...left,
        ...failures.map((failure) => `  docker said: ${failure}`),
        'Stop whatever uses it (another terminal running node strut, Docker Desktop), then run: node strut services:destroy',
      ].join('\n'),
    )
  }
  process.stdout.write(
    [
      `Removed ${project}'s Docker data:`,
      ...found,
      'To start again (new containers, packages and an empty database): npm run setup',
      '',
    ].join('\n'),
  )
  return 0
}

/** Docker or not: the committed project choice, unless this computer overrides it. */
function dockerMode() {
  const local = readJson('.strutvane/local/env.json')?.mode
  if (local === 'docker' || local === 'host') return local === 'docker'
  return readJson('strutvane.json')?.answers?.docker === true
}

/** The connection name for db:shell (mysql, mariadb, pgsql/postgres). */
function connection() {
  const env = readEnv()
  const value = String(env.DB_CONNECTION ?? '')
  return value === 'postgres' ? 'pgsql' : value === 'mariadb' ? 'mysql' : value
}

/**
 * The `strutvane` program of the installed framework, read from its package.json `bin` (so this
 * file never guesses a path inside the package).
 */
function frameworkProgram() {
  const folder = join(root, 'node_modules', '@strutvane', 'framework')
  const manifest = (() => {
    try {
      return JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'))
    } catch {
      return undefined
    }
  })()
  if (manifest === undefined) stop('Dependencies are not installed yet. Run: npm run setup')
  const bin = typeof manifest.bin === 'string' ? manifest.bin : manifest.bin?.strutvane
  if (typeof bin !== 'string' || bin.includes('..') || isAbsolute(bin)) {
    stop('The installed @strutvane/framework has no "strutvane" program. Run: npm run setup')
  }
  return join(folder, bin)
}

const inContainer = process.env.STRUTVANE_IN_CONTAINER === '1'

/**
 * The commands that serve the app on APP_PORT. Only one can listen at a time, so a new one stops
 * the one left over in the container (below).
 */
const SERVER_COMMANDS = new Set(['dev', 'start'])

/**
 * Where a server started in the app container leaves its mark: one empty file per running
 * `node strut dev|start`, named `<pid>-<start time>`. The folder is the container's own /tmp,
 * never the project folder, so it disappears with the container and never reaches git.
 */
const SERVERS_FOLDER = join(tmpdir(), 'strutvane-servers')

/** One process from /proc/<pid>/stat: state, parent, group and start time (Linux only). */
function processInfo(pid) {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8')
    // The name (field 2) is in parentheses and may hold spaces: read after the last ')'.
    const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ')
    return {
      pid,
      state: fields[0],
      parent: Number(fields[1]),
      group: Number(fields[2]),
      started: fields[19],
    }
  } catch {
    return undefined
  }
}

/** Every process in the container that has not finished (zombies are finished). */
function liveProcesses() {
  let names = []
  try {
    names = readdirSync('/proc')
  } catch {}
  return names
    .filter((name) => /^\d+$/.test(name))
    .map((name) => processInfo(Number(name)))
    .filter((info) => info !== undefined && info.state !== 'Z' && info.state !== 'X')
}

/** The left-over server's whole tree: its descendants, and its process group if it leads one. */
function serverTree(pid) {
  const all = liveProcesses()
  const tree = new Set([pid])
  for (let grew = true; grew; ) {
    grew = false
    for (const info of all) {
      if (!tree.has(info.pid) && (tree.has(info.parent) || info.group === pid)) {
        tree.add(info.pid)
        grew = true
      }
    }
  }
  tree.delete(process.pid)
  return [...tree]
}

/** Wait without a timer (this file runs synchronously). */
function pause(milliseconds) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, milliseconds)
}

/** Send a signal to each pid; a process that is already gone is fine. */
function signalAll(pids, signal) {
  for (const pid of pids) {
    try {
      process.kill(pid, signal)
    } catch {}
  }
}

/** Wait until none of `pids` is still running, up to `milliseconds`. True when all are gone. */
function waitForExit(pids, milliseconds) {
  const deadline = Date.now() + milliseconds
  for (;;) {
    const live = new Set(liveProcesses().map((info) => info.pid))
    if (!pids.some((pid) => live.has(pid))) return true
    if (Date.now() >= deadline) return false
    pause(100)
  }
}

/** The note a replacing server leaves next to an old server's mark: "you were replaced". */
const REPLACED = '.replaced'

/**
 * Stop a dev server left running in the app container (acceptance D-04), or still running in
 * another terminal: only one can serve APP_PORT (decision D-04: the newest wins). `docker compose
 * exec` does not stop the command in the container when the command on your computer ends (a
 * closed terminal, a killed `npm run dev`), so the next start found APP_PORT taken. Each server
 * records its pid and start time; the start time proves a pid was not reused by another program.
 *
 * Only the server process tree is stopped, never a container: the database and Mailpit keep
 * running (issue #20). The old `node strut` itself is left to end on its own, after it read the
 * note this one leaves (`<mark>.replaced`), so its terminal says what happened instead of showing
 * a bare exit. The server gets SIGTERM (a clean shutdown), then SIGKILL after 10 s.
 */
function stopLeftoverServers() {
  let marks = []
  try {
    marks = readdirSync(SERVERS_FOLDER)
  } catch {}
  for (const mark of marks) {
    const match = /^(\d+)-(\d+)$/.exec(mark)
    if (match === null) {
      // A note whose server is gone (it read it, or was killed first): nothing to stop.
      if (mark.endsWith(REPLACED) && !marks.includes(mark.slice(0, -REPLACED.length))) {
        rmSync(join(SERVERS_FOLDER, mark), { force: true })
      }
      continue
    }
    const pid = Number(match[1])
    const info = processInfo(pid)
    if (info !== undefined && info.state !== 'Z' && info.started === match[2]) {
      process.stderr.write(
        `Stopping this project's other ${command === 'start' ? 'server' : 'dev server'} (pid ${pid} in the app container), so this one can use the port. The containers keep running.\n`,
      )
      writeFileSync(join(SERVERS_FOLDER, `${mark}${REPLACED}`), command)
      const tree = serverTree(pid).filter((member) => member !== pid)
      signalAll(tree, 'SIGTERM')
      if (!waitForExit(tree, 10_000)) {
        signalAll(tree, 'SIGKILL')
        if (!waitForExit(tree, 2_000)) {
          stop(
            `The server left in the app container (pid ${pid}) did not stop. Restart the containers: node strut services:down, then node strut services:up`,
          )
        }
      }
      // Its own `node strut` now prints the note and ends; a stuck one is stopped too.
      if (!waitForExit([pid], 5_000)) {
        signalAll([pid], 'SIGKILL')
        waitForExit([pid], 2_000)
      }
    }
    rmSync(join(SERVERS_FOLDER, mark), { force: true })
    rmSync(join(SERVERS_FOLDER, `${mark}${REPLACED}`), { force: true })
  }
}

/**
 * Inside the app container: run `dev` / `start` after stopping a left-over one, with a mark that
 * the next start can find. The mark is removed when this one ends normally; a mark left by a
 * killed one is cleaned up the next time. When a newer `dev` / `start` of this project replaced
 * this one, say so in this terminal and end with exit code 0 (nothing failed).
 */
function runServer(program, programArgs) {
  const self = processInfo(process.pid)
  if (self === undefined) return run(process.execPath, [program, ...programArgs])
  stopLeftoverServers()
  mkdirSync(SERVERS_FOLDER, { recursive: true, mode: 0o700 })
  const mark = join(SERVERS_FOLDER, `${process.pid}-${self.started}`)
  writeFileSync(mark, '')
  let code = 1
  try {
    code = run(process.execPath, [program, ...programArgs])
  } finally {
    rmSync(mark, { force: true })
  }
  let replacedBy = ''
  try {
    replacedBy = readFileSync(`${mark}${REPLACED}`, 'utf8').trim()
  } catch {}
  if (replacedBy === '') return code
  rmSync(`${mark}${REPLACED}`, { force: true })
  const script = replacedBy === 'start' ? 'npm start' : 'npm run dev'
  process.stderr.write(
    `\nStopped: another "${script}" of this project took over (started in another terminal). The containers keep running; this terminal is free.\n`,
  )
  return 0
}

if (command === 'setup') process.exit(setup())

if (dockerMode() && !inContainer) {
  if (command === 'services:up') {
    // Checks every published port first; containers that already run are left as they are.
    await ensureServices()
    printPorts()
    process.exit(0)
  }
  if (command === 'services:destroy') process.exit(destroyServices())
  if (command === 'services:down') {
    const volumes = argv.includes('--volumes')
    if (volumes) confirmVolumes()
    process.exit(compose(['down', ...(volumes ? ['-v'] : [])]).status ?? 1)
  }
  if (command === 'services:status') process.exit(compose(['ps']).status ?? 1)
  if (command === 'services:logs') {
    process.exit(
      compose(['logs', '--follow', ...argv.slice(1).filter((a) => /^[a-z][a-z0-9-]*$/.test(a))])
        .status ?? 1,
    )
  }
  if (command === 'db:shell') {
    const script = DB_SHELL[connection()]
    if (script === undefined)
      stop('This project uses SQLite: open database/database.sqlite with any SQLite tool.')
    process.exit(execIn('db', script))
  }
  if (command.startsWith('services:')) {
    stop(
      `Unknown command ${command}. The services commands: services:up, services:down [--volumes], services:status, services:logs [service], services:destroy [--yes]`,
    )
  }
  // A server needs its containers: start what is not running (after the port checks), so a
  // second `npm run dev` restarts nothing, and a port another project took since is moved.
  if (SERVER_COMMANDS.has(command) && (await ensureServices())) printPorts()
  if (command === 'shell') process.exit(execIn('app', CONTAINER_SHELL))
  if (PASS_THROUGH.has(command)) process.exit(execIn('app', argv))
  process.exit(execIn('app', ['node', 'strut', ...args], envNamesToForward(args)))
}

if (PASS_THROUGH.has(command)) process.exit(runHere(command, argv.slice(1)))

if (command.startsWith('services:')) {
  stop('This project runs without Docker, so there are no services to start or stop.')
}

if (inContainer && SERVER_COMMANDS.has(command)) {
  process.exit(runServer(frameworkProgram(), args))
}

process.exit(run(process.execPath, [frameworkProgram(), ...args]))
