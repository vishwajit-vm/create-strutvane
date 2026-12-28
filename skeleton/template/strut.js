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
//   `services:rename` gives a project with a plain (maybe shared) name its own, keeping its data;
// - the Sail-style pass-throughs `node strut npm|npx|node <args>` and `node strut shell`;
// - everything else is a framework command: it runs the `strutvane` program of the installed
//   @strutvane/framework (migrate, make:*, dev, list, ...). Arguments are passed as they are, with
//   no shell in between, and the exit code comes back to you.
//
// From strutvane-skeleton (template/strut.js). You may change it; `npm run setup` never overwrites it.
import { spawn, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import {
  closeSync,
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  realpathSync,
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

/** A Docker name strut.js accepts: lowercase letters, digits and "-", not starting with "-". */
const COMPOSE_NAME = /^[a-z0-9][a-z0-9-]*$/

/** A new Docker name for this project: `<base>-<6 random hex>` (create-strutvane does the same). */
function newProjectName(base) {
  const plain =
    String(base)
      .toLowerCase()
      .replace(/[^a-z0-9-]/g, '-')
      .replace(/^-+/, '') || 'app'
  return `${plain.replace(/-[0-9a-f]{6}$/, '')}-${randomBytes(3).toString('hex')}`
}

/**
 * The Docker name of this project (`docker compose -p`), from .env. Refused unless it is
 * lowercase letters, digits and "-" (`services:rename` accepts any, to move away from one).
 */
function projectName() {
  const project = readEnv().COMPOSE_PROJECT_NAME
  if (!project) stop('COMPOSE_PROJECT_NAME is missing in .env. Run: npm run setup')
  if (!COMPOSE_NAME.test(project) && command !== 'services:rename') {
    stop(
      `COMPOSE_PROJECT_NAME in .env is "${project}": use lowercase letters, digits and "-" only, starting with a letter or digit. To change it and keep your data: node strut services:rename`,
    )
  }
  return project
}

/**
 * Where this project's Docker name was claimed, on this computer (git-ignored machine state):
 * `{ name, folder, generated }`. `folder` is the real path of the project folder at that moment;
 * `generated` is true when create-strutvane or `services:rename` made the name (a random code),
 * so no other folder can have chosen it. Written by the installer when it claims the name, by
 * `services:rename`, and at the first start of a project without one.
 */
const NAME_RECORD = join(root, '.strutvane', 'local', 'docker-name.json')

/**
 * The record, or undefined when there is none, it cannot be read, or its folder is not a full
 * path here (a relative one judges nothing; it is rewritten for this folder with generated: false).
 */
function nameRecord() {
  const record = readJson('.strutvane/local/docker-name.json')
  return typeof record?.name === 'string' &&
    typeof record?.folder === 'string' &&
    isAbsolute(record.folder)
    ? record
    : undefined
}

/**
 * Does git track the name record? It is this computer's state (.strutvane/local/ is git-ignored);
 * committed, every clone would carry a folder of the computer it was made on.
 */
function nameRecordInGit() {
  const result = spawnSync(
    'git',
    ['ls-files', '--error-unmatch', '--', '.strutvane/local/docker-name.json'],
    { cwd: root, stdio: 'ignore', windowsHide: true, timeout: 10_000 },
  )
  return result.status === 0
}

/** Record that this folder uses `name` (see NAME_RECORD). */
function writeNameRecord(name, generated) {
  let folder = root
  try {
    folder = realpathSync.native(root)
  } catch {}
  mkdirSync(dirname(NAME_RECORD), { recursive: true })
  writeFileSync(NAME_RECORD, `${JSON.stringify({ name, folder, generated }, null, 2)}\n`)
}

/**
 * Why another project folder may use this Docker name too, or undefined when it cannot: the name
 * was generated for this very folder. A shape like `shop-3fa91c` proves nothing (`cafe-facade`).
 */
function sharedNameReason(project) {
  const record = nameRecord()
  if (record === undefined || record.name !== project || record.generated !== true) {
    return 'was not made for this project by create-strutvane or services:rename (it may be typed by hand, from an older installer, or taken over from a moved folder), so another project folder may use it too'
  }
  if (!samePath(record.folder, root)) {
    return `was made for ${record.folder}, not this folder: this may be a copy of that project, which uses the same data`
  }
  return undefined
}

/**
 * Before a start uses the volumes: when the name was recorded for another folder, this folder
 * is that project moved, or a copy of it (`cp -r shop shop-v2` copies .env, so the copy would
 * open, migrate and later delete the original's database). Moved: the record follows (asked in a
 * terminal, or `--adopt-moved`). Copied, or the original folder still exists: refused, with the
 * fix (`services:rename` copies the data to a name of its own). A folder this computer cannot
 * check (a drive that is not connected) is refused unless `--adopt-moved`, never asked. A move
 * taken over is recorded with generated: false, so deletes from here still need the name typed.
 * Without a record (a project from an older installer), this folder is recorded now, so later
 * copies are noticed.
 */
function checkCopied(project) {
  const record = nameRecord()
  if (record === undefined || record.name !== project) {
    writeNameRecord(project, false)
    return
  }
  if (samePath(record.folder, root)) return
  const copyFix = [
    `If this is a copy, give it its own name first: node strut services:rename   (copies the data to a name of its own; the original keeps its own)`,
    'or set a new COMPOSE_PROJECT_NAME in .env and run: npm run setup   (an empty database)',
  ]
  // Judged like a container's folder (folderState), except that Docker's own place does not
  // matter here: the record is a path of this computer, written by this computer.
  const where = hostFolderState(record.folder)
  if (where === 'present') {
    stop(
      [
        `The Docker name "${project}" belongs to the project in ${record.folder}, which still exists: this folder is a copy of it. Nothing was started, so its data is untouched.`,
        ...copyFix,
      ].join('\n'),
    )
  }
  const inGit = nameRecordInGit()
  if (inGit || !nativePath(record.folder)) {
    // Written on another computer or system (or committed and cloned): it says nothing about this
    // one, so neither "moved" nor "copied" applies.
    stop(
      [
        `.strutvane/local/docker-name.json says the Docker name "${project}" was set up in ${record.folder}, ${inGit ? 'and git tracks that file' : 'a path of another system'}. The file is machine-local: it must not be committed or copied between computers. Nothing was started.`,
        ...(inGit
          ? [
              'Remove it from git (your copy stays): git rm --cached .strutvane/local/docker-name.json   then commit.',
            ]
          : []),
        'Then delete that file and run the command again: this folder is recorded as its own (deletes still need the name typed).',
        ...copyFix,
      ].join('\n'),
    )
  }
  if (where === 'unknown' && !adoptMoved) {
    // A drive or share that is not connected looks like a missing folder: never a reason to take
    // the name over, and never asked, like a container folder this computer cannot check.
    stop(
      [
        `The Docker name "${project}" was set up for ${record.folder}, a folder this computer cannot check (a drive or share that is not connected, or strut.js running inside a container). Nothing was started.`,
        'If that folder is connected again, this folder is a copy of it: give it its own name (below).',
        'If the project was moved here: node strut services:up --adopt-moved',
        ...copyFix,
      ].join('\n'),
    )
  }
  let moved = adoptMoved
  if (!moved && interactive) {
    process.stdout.write(
      `This project was set up in ${record.folder}, which no longer exists. The drive or share it was on may just be disconnected: answer c (copy) if so. Was it moved here (m), or is this a copy (c)? `,
    )
    moved = typedLine().toLowerCase().startsWith('m')
  }
  if (!moved) {
    stop(
      [
        `The Docker name "${project}" was set up for ${record.folder}, which no longer exists. Nothing was started.`,
        'If the project was moved here: node strut services:up --adopt-moved',
        ...copyFix,
      ].join('\n'),
    )
  }
  // Taken over, not generated here: what was told (a move) cannot be proved, so later deletes
  // from this folder (services:destroy, services:down --volumes) still need the name typed.
  writeNameRecord(project, false)
}

/**
 * A name another folder may use: say so once, with the fix that keeps the data.
 */
function warnSharedName(project) {
  const reason = sharedNameReason(project)
  if (reason === undefined) return
  process.stderr.write(
    `Note: the Docker name "${project}" (COMPOSE_PROJECT_NAME in .env) ${reason}. Give this project its own name, keeping its data: node strut services:rename\n`,
  )
}

/**
 * Deleting under a name another folder may use asks for the name to be typed, always: `--yes`
 * and `--force` are not enough.
 */
function confirmSharedName(project, what) {
  const reason = sharedNameReason(project)
  if (reason === undefined) return false
  if (!interactive) {
    stop(
      `Nothing was deleted. The Docker name "${project}" ${reason}: ${what} needs the name typed in a terminal (--yes and --force are not enough). Or first give this project its own name, keeping its data: node strut services:rename`,
    )
  }
  process.stdout.write(`The Docker name "${project}" ${reason}. Type ${project} to confirm: `)
  if (typedLine() !== project) stop('Not confirmed: nothing was deleted.')
  return true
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

/**
 * Run docker compose for this project, after checking the name is this folder's own (`use` as in
 * ownProject: 'read' unless the command starts or removes containers).
 */
function compose(rest, options = {}) {
  // `config` only reads the compose file: no container is involved.
  const project = options.use === 'config' ? projectName() : ownProject(undefined, options.use)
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

/**
 * Are two folders the same on this computer? Each side is turned into its real path on its own
 * (links, junctions, 8.3 short names; the real path has the case on disk). When both exist they
 * are compared exactly; when one does not, without case on Windows and macOS, whose file systems
 * ignore it by default.
 */
function samePath(a, b) {
  const clean = (path) => path.replace(/[\\/]+$/, '')
  const real = (path) => {
    try {
      return { path: clean(realpathSync.native(path)), real: true }
    } catch {
      return { path: clean(resolve(path)), real: false }
    }
  }
  const left = real(a)
  const right = real(b)
  if (left.real && right.real) return left.path === right.path
  return process.platform === 'win32' || process.platform === 'darwin'
    ? left.path.toLowerCase() === right.path.toLowerCase()
    : left.path === right.path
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
    // Each field as JSON (a folder name may hold any character; JSON escapes tabs and newlines).
    goTemplate(
      `[[json .Names]]\t[[json (.Label "com.docker.compose.service")]]\t[[json .State]]\t[[json (.Label "${PROJECT_LABEL}.working_dir")]]\t[[json .Ports]]`,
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
      let fields
      try {
        fields = line.split('\t').map((field) => JSON.parse(field))
      } catch {}
      if (!Array.isArray(fields) || fields.length !== 5 || typeof fields[0] !== 'string') {
        stop(
          `Docker listed this project's containers in a form strut.js does not read (${line}). Update Docker Desktop, then run the command again. Nothing was run.`,
        )
      }
      const [name, service, state, folder, ports] = fields.map((field) => String(field ?? ''))
      return { name, service, state, folder, ports: publishedHostPorts(ports) }
    })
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

/** `--adopt-moved`: the developer says containers of an old or unreadable folder are this project's. */
let adoptMoved = argv.includes('--adopt-moved')

/**
 * Is strut.js itself running in a container (a dev container, Codespaces, a forwarded Docker
 * socket)? Then the folders in Docker's labels belong to another file system: never judged here.
 */
function insideContainer() {
  return (
    existsSync('/.dockerenv') ||
    (process.env.REMOTE_CONTAINERS ?? '') !== '' ||
    (process.env.CODESPACES ?? '') !== ''
  )
}

let dockerLocal

/**
 * Does Docker run on this computer? Its folder labels are only paths here when it does: a remote
 * engine (DOCKER_HOST or a context over tcp:// or ssh://) records folders of another machine.
 */
function dockerIsLocal() {
  if (dockerLocal !== undefined) return dockerLocal
  let host = process.env.DOCKER_HOST ?? ''
  if (host === '') {
    const result = docker([
      'context',
      'inspect',
      '--format',
      goTemplate('[[.Endpoints.docker.Host]]'),
    ])
    host = result.status === 0 ? String(result.stdout).trim() : ''
  }
  dockerLocal = /^(unix|npipe):\/\//.test(host)
  return dockerLocal
}

/**
 * The root a path hangs from and must exist for the path to be judged: a drive (`D:\`), a share
 * (`\\server\share\`), or a mount point (`/Volumes/USB`, `/media/me/USB`, `/mnt/data`, ...).
 */
function mountRoot(path) {
  if (process.platform === 'win32') {
    const share = /^[\\/]{2}([^\\/]+)[\\/]([^\\/]+)/.exec(path)
    if (share !== null) return `\\\\${share[1]}\\${share[2]}\\`
    return `${path.slice(0, 2)}\\`
  }
  const mount =
    /^\/(Volumes\/[^/]+|media\/[^/]+(\/[^/]+)?|run\/media\/[^/]+\/[^/]+|mnt\/[^/]+)/.exec(path)
  return mount === null ? '/' : mount[0]
}

/**
 * Is that root really there? On Windows: it exists. Elsewhere a mount point is an ordinary empty
 * folder while nothing is mounted on it, so it must also sit on another device than its parent.
 */
function rootMounted(rootPath) {
  if (pathState(rootPath) !== 'present') return false
  if (process.platform === 'win32' || rootPath === '/') return true
  try {
    return statSync(rootPath).dev !== statSync(dirname(rootPath)).dev
  } catch {
    return false
  }
}

/** Exists, missing, or cannot tell (no permission, the drive answers with an error). */
function pathState(path) {
  try {
    return statSync(path, { throwIfNoEntry: false }) === undefined ? 'gone' : 'present'
  } catch {
    return 'unknown'
  }
}

/**
 * Where another folder's containers came from, as far as this computer can tell:
 * - 'present': that project folder exists (another project, or this one copied): never touched;
 * - 'gone': a path of this computer whose drive is there but whose folder is not (this project,
 *   moved or renamed);
 * - 'unknown': a path this computer cannot judge (another OS's form, like /mnt/c/... from WSL on
 *   Windows; a drive, share or mount that is not connected; Docker on another machine). Treated as
 *   someone else's until the developer says otherwise (`--adopt-moved`).
 * It checks the project folder itself, not docker/compose.yaml (`git clean -fdX` deletes that).
 */
function folderState(folder) {
  if (!nativePath(folder) || insideContainer() || !dockerIsLocal()) return 'unknown'
  return hostFolderState(folder, [folder, dirname(folder)])
}

/** A full path in this computer's own form: a drive or share on Windows, `/...` elsewhere. */
function nativePath(path) {
  return process.platform === 'win32'
    ? /^([A-Za-z]:[\\/]|[\\/]{2}[^\\/]+[\\/][^\\/]+)/.test(path)
    : path.startsWith('/') && !path.includes('\\')
}

/**
 * A folder of this computer: 'present', 'gone' (its drive, share or mount is there, the folder is
 * not) or 'unknown' (another system's path form, strut.js inside a container, a root that is not
 * connected or mounted, or a check that errors). `paths` are the paths whose existence counts as
 * the folder's (folderState also counts the parent of a container's docker/ folder).
 */
function hostFolderState(folder, paths = [folder]) {
  if (!nativePath(folder) || insideContainer()) return 'unknown'
  if (!rootMounted(mountRoot(folder))) return 'unknown'
  const states = paths.map(pathState)
  if (states.includes('present')) return 'present'
  return states.includes('unknown') ? 'unknown' : 'gone'
}

/** Each container with the folder it was made in, one per line. */
function containerFolders(containers) {
  return containers.map((container) => `  ${container.name}: made in ${dirname(container.folder)}`)
}

/**
 * The project's Docker name, refusing one that another project folder's containers use (issue
 * #20). Two folders with the same Docker name (two copies named "shop", or a project made before
 * names were unique) would share containers: `node strut migrate` here would run in the other
 * project's container, and `services:up` would recreate it with this folder's files.
 *
 * `use` says what the command does with the containers:
 * - 'read' (status, logs, commands in the app container) and 'remove' (down, destroy) never take
 *   over containers of another folder: when this project was moved, `node strut services:up`
 *   recreates them here first (or `--adopt-moved` says they are this project's);
 * - 'start' (services:up, dev, start) takes back containers whose folder is gone: they are this
 *   project's from before a move, and are recreated for this folder.
 * Containers whose folder still exists are always refused, and so are those whose folder this
 * computer cannot judge, unless `--adopt-moved` is given.
 */
function ownProject(containers, use = 'read') {
  const project = projectName()
  if (ownProjectChecked === `${use}:${project}` && containers === undefined) return project
  const foreign = foreignContainers(containers ?? projectContainers(project)).map((container) => ({
    ...container,
    where: folderState(container.folder),
  }))
  const others = foreign.filter((container) => container.where === 'present')
  if (others.length > 0) {
    const folder = dirname(others[0].folder)
    stop(
      [
        `The Docker name "${project}" (COMPOSE_PROJECT_NAME in .env) is already used by another project folder: ${folder}`,
        `  its containers: ${others.map((container) => container.name).join(', ')}`,
        'Nothing was run, so that project is untouched. The database under this name is the one that folder uses, and it stays there.',
        'Give this project its own name: set',
        `  COMPOSE_PROJECT_NAME=${newProjectName(project)}`,
        'in .env, then run: npm run setup   (it creates this project’s own containers, packages and an empty database)',
      ].join('\n'),
    )
  }
  const unknown = foreign.filter((container) => container.where === 'unknown')
  if (unknown.length > 0 && !adoptMoved) {
    stop(
      [
        `Containers named "${project}" (COMPOSE_PROJECT_NAME in .env) were made in a folder this computer cannot check (a path of another system, a drive or share that is not connected, or Docker on another machine):`,
        ...containerFolders(unknown),
        'Nothing was run. If that folder is connected again, it is another project: give this one its own name in .env.',
        'If they are this project’s from before it was moved, say so once: node strut services:up --adopt-moved',
      ].join('\n'),
    )
  }
  const moved = foreign.filter((container) => container.where === 'gone')
  // A folder that looks gone may be on a drive that is not connected: taking the containers
  // over is never automatic. A start asks in a terminal; otherwise --adopt-moved says so.
  if (moved.length > 0 && use === 'start' && !adoptMoved && interactive) {
    process.stdout.write(
      [
        "This project's containers were made in another folder, which no longer exists:",
        ...containerFolders(moved),
        'If that folder is on a drive or share that is not connected, answer n.',
        'Was this project moved here, so they are its own (y/n)? ',
      ].join('\n'),
    )
    adoptMoved = typedLine().toLowerCase().startsWith('y')
  }
  if (moved.length > 0 && !adoptMoved) {
    stop(
      [
        `This project's containers were made in another folder, which no longer exists (the project was moved or renamed):`,
        ...containerFolders(moved),
        use === 'start'
          ? 'Nothing was run. If the project was moved here, take them over (recreated for this folder, your database is kept): node strut services:up --adopt-moved'
          : 'Nothing was run. Recreate them for this folder first (your database is kept): node strut services:up --adopt-moved',
      ].join('\n'),
    )
  }
  ownProjectChecked = `${use}:${project}`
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
      `This project's containers were made in ${dirname(moved[0].folder)}, not this folder. If the project was moved here, recreate them for this folder (your database is kept): node strut services:up --adopt-moved`,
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

/** How long a .env lock may be held before it counts as left by a killed run. */
const ENV_LOCK_STALE_MS = 30_000

/**
 * Put another run's fresh .env lock, moved aside as if it were stale, back in place. A hard link
 * keeps the file, its age and its nonce, and fails with EEXIST when a third run has locked since:
 * then the moved copy is dropped (its owner deletes only a lock holding its own nonce, so the new
 * lock stays). Any other failure (a file held for a moment, a share refusing links) keeps the
 * copy and tries again for a while; the lock of a run that may still be writing is never deleted.
 * If it never works, nothing is changed and the message names the copy.
 */
function restoreEnvLock(aside, lock) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      linkSync(aside, lock)
      rmSync(aside, { force: true }) // the second name of the same file: the lock stays
      return
    } catch (error) {
      if (error?.code === 'EEXIST') {
        rmSync(aside, { force: true })
        return
      }
      if (attempt >= 20) {
        stop(
          `Another strut.js run's .env lock was moved aside to ${aside} and could not be put back (${error?.code ?? error?.message ?? error}). Nothing was changed. Wait until no other strut.js run is changing .env, then delete ${aside} and run the command again.`,
        )
      }
      pause(50)
    }
  }
}

/**
 * Set keys in .env in place (other lines, comments and line endings kept), through a temporary
 * file and a rename, so an interrupted write never leaves half a .env.
 * - Two strut.js runs (two terminals moving ports) never overwrite each other's change: the
 *   read and the rename happen under an exclusive lock file (`.env.lock`, made with 'wx').
 * - A symlinked .env stays a link: the file it points to is written.
 * - Values are written as they are (no `$&` / `$1` expansion).
 * - When the rename fails (Windows: an editor or antivirus holds .env), the temporary copy, which
 *   holds the secrets, is deleted, and the message says what to do.
 */
function setEnvValues(changes) {
  let file = join(root, '.env')
  try {
    file = realpathSync(file)
  } catch {}
  const lock = `${file}.lock`
  // What this run writes into the lock: only a lock holding exactly this is ours to delete.
  const mine = `${process.pid} ${randomBytes(8).toString('hex')}\n`
  const lockAge = (path) => {
    try {
      return Date.now() - statSync(path).mtimeMs
    } catch {
      return 0
    }
  }
  let handle
  for (let attempt = 0; handle === undefined; attempt += 1) {
    try {
      handle = openSync(lock, 'wx', 0o600)
      writeFileSync(handle, mine)
    } catch (error) {
      if (error?.code !== 'EEXIST') {
        stop(
          `.env could not be locked for writing (${error?.message ?? error}). Nothing was changed.`,
        )
      }
      if (lockAge(lock) > ENV_LOCK_STALE_MS) {
        // Left by a killed run. Moved aside under a name of our own first, then checked again:
        // between the age check and the move another run may have cleared it and locked anew.
        const aside = `${lock}.${process.pid}.${randomBytes(4).toString('hex')}.stale`
        let movedAside = false
        try {
          renameSync(lock, aside)
          movedAside = true
        } catch {}
        if (movedAside) {
          if (lockAge(aside) > ENV_LOCK_STALE_MS) rmSync(aside, { force: true })
          // A fresh lock of another run: put it back, then wait for that run.
          else restoreEnvLock(aside, lock)
        }
      } else if (attempt >= 40) {
        stop(
          `.env is being changed by another strut.js run right now (${lock}). Run the command again; if no other one is running, delete that file first.`,
        )
      } else pause(50)
    }
  }
  const temporary = `${file}.${process.pid}.tmp`
  let failure
  try {
    let text = readFileSync(file, 'utf8')
    for (const [key, value] of Object.entries(changes)) {
      const line = new RegExp(`^${key}=.*$`, 'm')
      const replacement = `${key}=${value}`
      if (line.test(text)) text = text.replace(line, () => replacement)
      else text = `${text}${text === '' || text.endsWith('\n') ? '' : '\n'}${replacement}\n`
    }
    writeFileSync(temporary, text, { mode: 0o600 })
    renameSync(temporary, file)
  } catch (error) {
    failure = error
  } finally {
    rmSync(temporary, { force: true })
    closeSync(handle)
    // Only our own lock: a run that cleared it as stale (we took over 30 s) may hold it now.
    try {
      if (readFileSync(lock, 'utf8') === mine) rmSync(lock, { force: true })
    } catch {}
  }
  if (failure !== undefined) {
    stop(
      `.env could not be updated (${failure?.code ?? failure?.message ?? failure}): another program (an editor, an antivirus) may hold it. Close it and run the command again. Not saved: ${Object.entries(
        changes,
      )
        .map(([key, value]) => `${key}=${value}`)
        .join(', ')}`,
    )
  }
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
  const result = compose(['config', '--format', 'json'], { capture: true, use: 'config' })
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
  const project = ownProject(undefined, 'start')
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
  ownProject(containers, 'start')
  checkCopied(project)
  warnSharedName(project)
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
      [
        "This project's containers were made in another folder, which no longer exists: recreating them for this folder (volumes and the database are kept).",
        ...containerFolders(foreignContainers(containers)),
        '',
      ].join('\n'),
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
  const result = compose(['exec', ...tty, ...env, service, ...inner])
  const status = result.status ?? 1
  // Killed (137 / 143, or a signal): when the container went away underneath (services:destroy
  // or services:down in another terminal, Docker Desktop quit), say so instead of a bare code.
  if (status === 137 || status === 143 || result.signal !== null) {
    // The exec can end a moment before Docker reports the container gone: look for up to 3 s.
    const running = () =>
      projectContainers(projectName()).some(
        (container) => container.service === service && container.state === 'running',
      )
    let still = running()
    for (let look = 0; still && look < 6; look += 1) {
      pause(500)
      still = running()
    }
    if (!still) {
      process.stderr.write(
        `\nStopped: the ${service} container stopped or was removed while this ran (node strut services:down or services:destroy in another terminal, or Docker Desktop quit). Start it again: node strut services:up\n`,
      )
    }
  }
  return status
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
 *   committed strutvane.json runs from npm, which works from strutvane.json alone (see
 *   {@link installerFromNpm} for why it is fetched with `npm pack` first).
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
  return installerFromNpm(npm, version)
}

/**
 * Run the recorded create-strutvane version with `--resume`, with this project's npm guards intact.
 *
 * Why not just `npm exec --package=create-strutvane@${version}`: `.npmrc` holds new releases back
 * a day (`min-release-age=1`) and exempts our own packages by name, but `npm exec` (npm 11.19)
 * checks the package it runs against the age rule WITHOUT the exemptions. So for a day after
 * every installer release a teammate's `npm run setup` stopped with "No matching version found
 * for create-strutvane@${version} with a date before …" (acceptance B-23), and the only way past
 * it was switching the guard off for everything.
 *
 * Instead: `npm pack` (which does honour `min-release-age-exclude`) downloads exactly the
 * recorded version into a private temp folder, and `npm exec` runs that tarball. A tarball is not
 * age-checked, but the installer's own dependencies are installed by npm under this project's
 * `.npmrc` as always: third-party packages still wait a day, `@strutvane/*` does not. Only the
 * pinned version recorded in strutvane.json is ever fetched (no range, no tag). The temp folder
 * is removed afterwards (a run killed outright, for example by closing the terminal, may leave
 * it in the system temp folder).
 */
function installerFromNpm(npm, version) {
  const folder = mkdtempSync(join(tmpdir(), 'strutvane-setup-'))
  let problem
  let status = 1
  try {
    const tarball = join(folder, `create-strutvane-${version}.tgz`)
    const packed = spawnSync(
      process.execPath,
      [npm, 'pack', `create-strutvane@${version}`, '--pack-destination', folder, '--silent'],
      { cwd: root, stdio: ['ignore', 'ignore', 'inherit'], windowsHide: true },
    )
    if (packed.error || packed.status !== 0 || !existsSync(tarball)) {
      problem = `npm could not download create-strutvane@${version}, the installer that made this project (see the npm error above). Check your network and npm registry settings, then run: npm run setup`
    } else {
      // Not run(): its "could not start" path exits at once, before the clean-up below.
      const resumed = spawnSync(
        process.execPath,
        [npm, 'exec', '--yes', `--package=${tarball}`, '--', 'create-strutvane', '--resume', root],
        { cwd: root, stdio: 'inherit', windowsHide: true },
      )
      if (resumed.error) problem = `npm could not start: ${resumed.error.message}`
      else status = resumed.status ?? 1
    }
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
  // After the clean-up: stop() exits the process at once, which would skip the `finally`.
  if (problem !== undefined) stop(problem)
  return status
}

/** `services:down --volumes` deletes the database: confirm first (decision #6). */
function confirmVolumes() {
  if (confirmSharedName(projectName(), 'services:down --volumes')) return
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

/**
 * `services:down --volumes`: stop the containers, then remove only the volumes that are this
 * project's (the same rule as services:destroy, see projectObjects). Never `compose down -v`:
 * that also deletes a volume the compose file names itself (`name: shared-pg`), which other
 * projects may use.
 */
function downWithVolumes() {
  confirmVolumes()
  const project = projectName()
  const containers = projectContainers(project)
  ownProject(containers, 'remove')
  // Listed while the containers exist: their anonymous volumes are only found through them.
  const objects = projectObjects(project, containers)
  const down = compose(['down'], { use: 'remove' })
  if (down.status !== 0) return down.status ?? 1
  if (objects.volumes.length > 0) {
    const removed = docker(['volume', 'rm', ...objects.volumes])
    if (removed.status !== 0) {
      stop(
        `The containers stopped, but these volumes could not be removed: ${objects.volumes.join(', ')} (docker said: ${String(removed.stderr).trim()}). Stop whatever uses them, then run: node strut services:destroy`,
      )
    }
    process.stdout.write(`Removed the volumes: ${objects.volumes.join(', ')}\n`)
  }
  for (const line of describeKept(objects)) process.stdout.write(`${line}\n`)
  return 0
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
 * The volumes docker/compose.yaml declares, as Compose reads them with this .env: `own` are the
 * names Compose gives this project's volumes (`<project>_<key>`); `foreign` are the names it
 * points at that are not this project's to remove: `external: true`, or a `name:` override
 * (`name: shared-pg`), which other projects may share. Undefined when there is no compose file
 * or Compose cannot read it.
 */
function composeVolumes(project) {
  if (!existsSync(join(COMPOSE_FOLDER, 'compose.yaml'))) return undefined
  const result = compose(['config', '--format', 'json'], { capture: true, use: 'config' })
  let config
  try {
    config = result.status === 0 ? JSON.parse(String(result.stdout)) : undefined
  } catch {}
  if (config === undefined) return undefined
  const own = new Set()
  const foreign = new Set()
  for (const [key, volume] of Object.entries(config.volumes ?? {})) {
    const expected = `${project}_${key}`
    const name = typeof volume?.name === 'string' && volume.name !== '' ? volume.name : expected
    if (volume?.external === true || volume?.external?.name !== undefined || name !== expected) {
      foreign.add(name)
    } else own.add(name)
  }
  return { own, foreign }
}

/**
 * The Compose project label of each named volume that exists (`docker volume inspect`, JSON):
 * a Map of name → label ('' for none). Names that do not exist are left out.
 */
function volumeOwners(names) {
  if (names.length === 0) return new Map()
  // Prints a JSON array of the volumes that exist (and fails for the rest, which is fine here).
  const result = docker(['volume', 'inspect', ...names])
  let found = []
  try {
    found = JSON.parse(String(result.stdout) || '[]')
  } catch {
    stop(
      `Docker did not answer docker volume inspect (${String(result.stderr).trim()}). Start Docker Desktop, then run the command again. Nothing was deleted.`,
    )
  }
  return new Map(
    (Array.isArray(found) ? found : [])
      .filter((volume) => typeof volume?.Name === 'string')
      .map((volume) => [volume.Name, String(volume.Labels?.[PROJECT_LABEL] ?? '')]),
  )
}

/**
 * Everything Docker holds for this project, and nothing of anyone else's. Exact matches only (the
 * label filter compares the whole name, so "shop" never matches "shop-2"):
 * - its containers and the networks labelled with its Docker name;
 * - a volume only when it is this project's: labelled with this Docker name, or named
 *   `<project>_<key>` for a volume the compose file declares, or anonymous (64 hex) and mounted
 *   by one of its containers. Never a volume labelled with another project, never one the compose
 *   file marks external or gives its own `name:` (it may be shared): those are listed as kept.
 */
function projectObjects(project, containers) {
  const label = `label=${PROJECT_LABEL}=${project}`
  const names = containers.map((container) => container.name)
  const mounted =
    names.length === 0
      ? []
      : listed([
          'inspect',
          '--format',
          goTemplate('[[range .Mounts]][[if eq .Type "volume"]][[.Name]][["\\n"]][[end]][[end]]'),
          ...names,
        ])
  const labelled = listed(['volume', 'ls', '--filter', label, '--format', goTemplate('[[.Name]]')])
  const config = composeVolumes(project)
  const declared = config ?? { own: new Set(), foreign: new Set() }
  const candidates = [...new Set([...labelled, ...mounted, ...declared.own])]
  const owners = volumeOwners(candidates)
  const volumes = []
  const kept = []
  for (const name of candidates) {
    const owner = owners.get(name)
    if (owner === undefined) continue // does not exist
    if (declared.foreign.has(name)) kept.push(`${name} (external or shared in docker/compose.yaml)`)
    else if (owner !== '' && owner !== project) kept.push(`${name} (belongs to ${owner})`)
    // Without a readable compose file a `name:` override cannot be told apart: only the names
    // Compose itself gives (`<project>_<key>`) and anonymous volumes count.
    else if (
      config === undefined &&
      !name.startsWith(`${project}_`) &&
      !(ANONYMOUS_VOLUME.test(name) && mounted.includes(name))
    )
      kept.push(`${name} (docker/compose.yaml could not be read: maybe shared)`)
    else if (
      owner === project ||
      declared.own.has(name) ||
      (ANONYMOUS_VOLUME.test(name) && mounted.includes(name))
    )
      volumes.push(name)
    else kept.push(`${name} (not this project's)`)
  }
  return {
    containers: [...names].sort(),
    volumes: volumes.sort(),
    networks: listed(['network', 'ls', '--filter', label, '--format', goTemplate('[[.Name]]')]),
    kept: kept.sort(),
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

/** What a removal leaves alone on purpose, in words. */
function describeKept(objects) {
  return objects.kept.length > 0
    ? [`Kept (not this project's to remove): ${objects.kept.join(', ')}`]
    : []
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
  ownProject(containers, 'remove')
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
      ...(foreignContainers(containers).length > 0
        ? [
            'Containers made in another folder (taken as this project’s, --adopt-moved):',
            ...containerFolders(foreignContainers(containers)),
          ]
        : []),
      ...describeKept(objects),
      'The volumes hold your local database and installed packages: their data cannot be recovered.',
      'Your project files, .env and docker/compose.yaml are not touched. Other projects are not touched.',
      '',
    ].join('\n'),
  )
  if (confirmSharedName(project, 'services:destroy')) {
    // Confirmed by typing the name.
  } else if (!argv.includes('--yes') && !argv.includes('--force')) {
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

/**
 * `node strut services:rename [--yes]`: give this project a Docker name of its own
 * (`<name>-<6 random hex>`), keeping its data. For a project whose name has no code of its own
 * (made by an older installer, or typed by hand), which another folder may use too.
 *
 * Its containers are stopped (`docker compose down`, volumes kept), each of its named volumes is
 * copied to a new volume under the new name (with the app image: `cp -a`), and only then is the
 * new name written to .env. The old volumes stay until you remove them (the command is printed),
 * so nothing is lost if anything fails; on a failure the new volumes are removed again and .env
 * is unchanged.
 */
function renameProject() {
  const project = projectName()
  const containers = projectContainers(project)
  ownProject(containers, 'remove')
  // A running dev server or command would lose its containers halfway: stop them first.
  const running = containers.filter((container) => container.state === 'running')
  if (running.length > 0) {
    stop(
      `This project's containers are running (${running.map((container) => container.name).join(', ')}). Stop it first (close npm run dev, then node strut services:down), then run node strut services:rename again. Nothing was changed.`,
    )
  }
  const fresh = newProjectName(project)
  const objects = projectObjects(project, containers)
  const anonymous = objects.volumes.filter((volume) => ANONYMOUS_VOLUME.test(volume))
  // Named volumes only: an anonymous one belongs to its container and is recreated empty.
  const volumes = objects.volumes
    .filter((volume) => volume.startsWith(`${project}_`))
    .map((volume) => ({ from: volume, key: volume.slice(project.length + 1) }))
  // Never touch a volume that exists already: only the ones this run creates are undone.
  const existing = volumes
    .map((volume) => `${fresh}_${volume.key}`)
    .filter((target) => docker(['volume', 'inspect', target]).status === 0)
  if (existing.length > 0) {
    stop(
      `A volume with the new name exists already (${existing.join(', ')}). Run node strut services:rename again (it picks another name). Nothing was changed.`,
    )
  }
  const config = compose(['config', '--format', 'json'], { capture: true, use: 'config' })
  let image = ''
  try {
    image = String(JSON.parse(String(config.stdout)).services?.app?.image ?? '')
  } catch {}
  if (volumes.length > 0 && image === '') {
    stop(
      'docker/compose.yaml does not name the app image, so the data cannot be copied. Nothing was changed.',
    )
  }
  process.stdout.write(
    [
      `This gives the project its own Docker name: ${project} → ${fresh} (COMPOSE_PROJECT_NAME in .env).`,
      ...(volumes.length > 0
        ? [
            `Its data is copied to new volumes: ${volumes.map((volume) => `${volume.from} → ${fresh}_${volume.key}`).join(', ')}.`,
          ]
        : ['Docker holds no named volume under the old name: only .env changes.']),
      ...(anonymous.length > 0
        ? [
            `Anonymous volumes (${anonymous.join(', ')}) are not copied: they belong to the old containers, and the new ones start with empty ones.`,
          ]
        : []),
      ...(containers.length > 0
        ? ['Its stopped containers are removed first (node strut services:up makes new ones).']
        : []),
      'The old volumes are kept until you remove them.',
      '',
    ].join('\n'),
  )
  if (!argv.includes('--yes')) {
    if (!interactive)
      stop('Nothing was changed. To confirm without a question: node strut services:rename --yes')
    process.stdout.write(`Type ${project} to confirm: `)
    if (typedLine() !== project) stop('Not confirmed: nothing was changed.')
  }
  if (containers.length > 0) {
    const down = compose(['down'], { use: 'remove' })
    if (down.status !== 0) stop('The containers did not stop (see above). Nothing was changed.')
  }
  const made = []
  const removeMade = () => {
    if (made.length > 0) docker(['volume', 'rm', ...made.splice(0)])
  }
  const undo = (why) => {
    removeMade()
    stop(
      `${why} Nothing was changed: .env still says ${project}, and its volumes are as they were.`,
    )
  }
  // If writing .env fails after the copy (it stops the run), the copies go again.
  process.on('exit', removeMade)
  for (const volume of volumes) {
    const target = `${fresh}_${volume.key}`
    // Labelled like Compose's own, so `docker compose up` under the new name uses it as is.
    const created = docker([
      'volume',
      'create',
      '--label',
      `${PROJECT_LABEL}=${fresh}`,
      '--label',
      `com.docker.compose.volume=${volume.key}`,
      target,
    ])
    if (created.status !== 0)
      undo(`Docker could not create the volume ${target} (${String(created.stderr).trim()}).`)
    made.push(target)
    const copied = docker([
      'run',
      '--rm',
      '--user',
      '0:0',
      '--entrypoint',
      'sh',
      '-v',
      `${volume.from}:/from:ro`,
      '-v',
      `${target}:/to`,
      image,
      '-c',
      'cp -a /from/. /to/',
    ])
    if (copied.status !== 0)
      undo(`Copying ${volume.from} failed (${String(copied.stderr).trim()}).`)
  }
  setEnvValues({ COMPOSE_PROJECT_NAME: fresh })
  process.off('exit', removeMade)
  writeNameRecord(fresh, true)
  process.stdout.write(
    [
      `Done: this project's Docker name is ${fresh}. Start it: node strut services:up`,
      // Never a removal command here: other folders named the old way may still use these.
      ...(volumes.length > 0
        ? [
            `The volumes under the old name are kept: ${volumes.map((volume) => volume.from).join(', ')}. Another project folder with COMPOSE_PROJECT_NAME=${project} may still use them; remove them only from such a folder, with node strut services:destroy (it asks you to type the name).`,
          ]
        : []),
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
  if (command === 'services:rename') process.exit(renameProject())
  if (command === 'services:down') {
    if (argv.includes('--volumes')) process.exit(downWithVolumes())
    process.exit(compose(['down'], { use: 'remove' }).status ?? 1)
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
      `Unknown command ${command}. The services commands: services:up [--adopt-moved], services:down [--volumes], services:status, services:logs [service], services:destroy [--yes], services:rename [--yes]`,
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
