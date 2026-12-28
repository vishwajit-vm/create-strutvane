/**
 * Leftover Docker data under this project's Compose name (acceptance I-04, 2026-12-14).
 *
 * Why: Docker mode names its containers and volumes after `COMPOSE_PROJECT_NAME` (`my-app` →
 * `my-app_node-modules`, `my-app_db-data`). Deleting a project folder does not delete its volumes,
 * so a NEW project with the same name in the same place silently mounted the OLD ones: npm said
 * "up to date" over an old framework (whose CLI then lacked `auth:migration`), and the old MySQL
 * data kept the old passwords, which the freshly generated `DB_PASSWORD` no longer matched.
 *
 * When the check runs: only while the project's Compose name is still unclaimed, which the
 * installer marks with {@link LEFTOVER_CHECK_FILE} whenever it writes a NEW `.env` in Docker mode
 * (a new project, or a fresh clone / deleted `.env` that setup restores). New secrets cannot open
 * old data, so any volume under the name at that moment belongs to something else. The marker is
 * removed once the name is claimed (free, cleaned, or replaced), BEFORE the first `compose up`, so
 * this project's own volumes are never taken for leftovers on a later `npm run setup`. Projects
 * made by an older installer have no marker and are never checked.
 *
 * What happens when something is found (the default is never to delete):
 * - containers that run, or that were made in another folder (`com.docker.compose.project.
 *   working_dir`): they are another project's, live or moved. Interactive: that folder is named,
 *   and only "Use a different project name" (the default) or "Stop" are offered;
 * - only volumes (no container says whose they are): they may belong to a project that was moved.
 *   Interactive: "Use a different project name" (the default), "Remove it" or "Stop";
 * - stopped containers made in this very folder (a deleted project's): the same three choices;
 * - `--yes`, CI or no terminal: nothing is deleted. The project gets the first free name
 *   `<name>-2`, `<name>-3`, … in `.env` (`COMPOSE_PROJECT_NAME`, which the installer and `strut.js`
 *   pass as `docker compose -p` on every call), and the output says what was found and how to
 *   remove it.
 *
 * Only exact matches count: the `com.docker.compose.project` label equal to the name (Docker
 * compares the whole value), or a volume named exactly `<name>_<key>` for a key this installer's
 * compose files declare. A prefix match would catch another project (`my` vs `my_app`).
 *
 * @module
 */
import { existsSync, mkdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { setEnvValue } from '../env-file.ts'
import { printableLine } from '../printable.ts'
import { CANCEL, type Choice } from '../prompter.ts'
import { lastLines } from '../spawn.ts'
import { COMPOSE_VOLUME_KEYS } from '../templates/compose.ts'
import { composeName, composeNameProblem } from './compose.ts'
import { envValue, readEnvFile, writeEnvFile } from './env-io.ts'
import { failed, type StepContext, type StepOutcome } from './types.ts'

/**
 * The marker (git-ignored machine state, path parts inside the project): present while this
 * project's Compose name has not been claimed on this computer yet.
 */
export const LEFTOVER_CHECK_FILE: readonly string[] = Object.freeze([
  '.strutvane',
  'local',
  'docker-name-unclaimed',
])

/** The marker's content: says what it is to anyone who opens it. */
export const LEFTOVER_CHECK_TEXT =
  'Setup checks for leftover Docker data under this project name before it starts the containers.\n'

/** How many numbered names (`-2` … `-50`) are tried before giving up. */
export const MAX_NAME_ATTEMPTS = 50

/** The label Compose puts on every container, volume and network it creates. */
const PROJECT_LABEL = 'com.docker.compose.project'

/** Docker objects left under one Compose project name. */
export interface Leftovers {
  readonly containers: readonly string[]
  readonly volumes: readonly string[]
  readonly networks: readonly string[]
  /** Containers that run (or restart, or are paused): never removed by the installer. */
  readonly running?: readonly string[]
  /** The project folders other than this one that the containers were made in. */
  readonly folders?: readonly string[]
}

/**
 * Are two folders the same on this computer? Each side becomes its real path on its own (links,
 * 8.3 names; the real path has the case on disk). Both exist: compared exactly. Otherwise without
 * case on Windows and macOS, whose file systems ignore it by default.
 */
export function sameFolder(
  a: string,
  b: string,
  platform: NodeJS.Platform = process.platform,
): boolean {
  const clean = (path: string) => path.replace(/[\\/]+$/, '')
  const real = (path: string): { path: string; real: boolean } => {
    try {
      return { path: clean(realpathSync.native(path)), real: true }
    } catch {
      return { path: clean(resolve(path)), real: false }
    }
  }
  const left = real(a)
  const right = real(b)
  if (left.real && right.real) return left.path === right.path
  return platform === 'win32' || platform === 'darwin'
    ? left.path.toLowerCase() === right.path.toLowerCase()
    : left.path === right.path
}

/** Is this leftover someone else's for sure (a container runs, or was made in another folder)? */
function belongsElsewhere(found: Leftovers): boolean {
  return (found.running?.length ?? 0) > 0 || (found.folders?.length ?? 0) > 0
}

/** Runs one docker command for this project (logged); tests fake it. */
type DockerRun = (args: readonly string[]) => Promise<{ code: number; output: string }>

/**
 * Is anything with data or a running process left? Networks alone are not: Compose reuses an
 * empty network, and it holds nothing.
 *
 * @example
 * hasLeftovers({ containers: [], volumes: ['my-app_db-data'], networks: [] }) // true
 */
export function hasLeftovers(found: Leftovers): boolean {
  return found.containers.length > 0 || found.volumes.length > 0
}

/** One name per line, blanks and duplicates dropped, in a stable order. */
function names(output: string): string[] {
  return [
    ...new Set(
      output
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line !== ''),
    ),
  ].sort()
}

/** One container: name, state and the folder Compose ran in (JSON per field: no splitting on tabs). */
const CONTAINER_FORMAT = `[{{json .Names}},{{json .State}},{{json (.Label "${PROJECT_LABEL}.working_dir")}}]`

/** The containers in `docker ps` output (one JSON array per line); `undefined` if unreadable. */
function parseContainers(
  output: string,
): { name: string; state: string; folder: string }[] | undefined {
  const rows: { name: string; state: string; folder: string }[] = []
  for (const line of output.split(/\r?\n/)) {
    if (line.trim() === '') continue
    try {
      const [name, state, folder] = JSON.parse(line) as unknown[]
      if (typeof name !== 'string' || name === '') return undefined
      rows.push({
        name,
        state: typeof state === 'string' ? state : '',
        folder: typeof folder === 'string' ? folder : '',
      })
    } catch {
      return undefined
    }
  }
  return rows
}

/**
 * List the containers, volumes and networks Docker holds under `project`, with which containers
 * run and which other project folders they were made in (`directory` is this project's folder).
 * `undefined` when Docker did not answer (the caller reports it: never guess "nothing there").
 *
 * @example
 * await findLeftovers(run, 'my-app', 'C:/code/my-app') // { containers: [], volumes: ['my-app_db-data'], networks: [], running: [], folders: [] }
 */
export async function findLeftovers(
  run: DockerRun,
  project: string,
  directory?: string,
): Promise<Leftovers | undefined> {
  const label = `label=${PROJECT_LABEL}=${project}`
  const containers = await run(['ps', '-a', '--filter', label, '--format', CONTAINER_FORMAT])
  const labelled = await run(['volume', 'ls', '--filter', label, '--format', '{{.Name}}'])
  // Exact names too: a volume whose labels were lost (created by hand, or by an old tool) would
  // still be mounted by `compose up`, with only a warning.
  const named = await run(['volume', 'ls', '--filter', `name=${project}_`, '--format', '{{.Name}}'])
  const networks = await run(['network', 'ls', '--filter', label, '--format', '{{.Name}}'])
  if ([containers, labelled, named, networks].some((result) => result.code !== 0)) return undefined
  const rows = parseContainers(containers.output)
  if (rows === undefined) return undefined
  const expected = new Set(COMPOSE_VOLUME_KEYS.map((key) => `${project}_${key}`))
  const ownDocker = directory === undefined ? undefined : join(directory, 'docker')
  return {
    containers: [...new Set(rows.map((row) => row.name))].sort(),
    running: rows
      .filter((row) => ['running', 'restarting', 'paused'].includes(row.state))
      .map((row) => row.name)
      .sort(),
    folders: [
      ...new Set(
        rows
          .filter(
            (row) =>
              row.folder !== '' && (ownDocker === undefined || !sameFolder(row.folder, ownDocker)),
          )
          .map((row) => dirname(row.folder)),
      ),
    ].sort(),
    volumes: [
      ...new Set([
        ...names(labelled.output),
        ...names(named.output).filter((name) => expected.has(name)),
      ]),
    ].sort(),
    networks: names(networks.output),
  }
}

/**
 * The leftovers in words, one line per kind (for the screen and the question).
 *
 * @example
 * describeLeftovers({ containers: [], volumes: ['my-app_db-data'], networks: [] }) // ['volumes: my-app_db-data']
 */
export function describeLeftovers(found: Leftovers): string[] {
  return [
    ...(found.volumes.length > 0 ? [`volumes: ${found.volumes.join(', ')}`] : []),
    ...(found.containers.length > 0 ? [`containers: ${found.containers.join(', ')}`] : []),
    ...(found.networks.length > 0 ? [`networks: ${found.networks.join(', ')}`] : []),
    ...((found.running?.length ?? 0) > 0 ? [`running: ${found.running?.join(', ')}`] : []),
    // Folders come from Docker labels any program can set: printable, one line each.
    ...((found.folders?.length ?? 0) > 0
      ? [`made in: ${(found.folders ?? []).map(printableLine).join(', ')}`]
      : []),
  ]
}

/**
 * The docker commands that delete exactly these leftovers (printed, and run on "Remove it").
 * Containers first: a volume in use by a container cannot be removed. Never `rm -f`: a container
 * that runs is someone's, and Docker refuses to remove it.
 *
 * @example
 * removalCommands({ containers: ['my-app-db-1'], volumes: ['my-app_db-data'], networks: [] })
 * // [['rm', 'my-app-db-1'], ['volume', 'rm', 'my-app_db-data']]
 */
export function removalCommands(found: Leftovers): string[][] {
  return [
    ...(found.containers.length > 0 ? [['rm', ...found.containers]] : []),
    ...(found.volumes.length > 0 ? [['volume', 'rm', ...found.volumes]] : []),
    ...(found.networks.length > 0 ? [['network', 'rm', ...found.networks]] : []),
  ]
}

/**
 * The first numbered name with nothing left under it: `<base>-2`, `<base>-3`, … `undefined`
 * after {@link MAX_NAME_ATTEMPTS} tries or when Docker stops answering.
 *
 * @example
 * await freeProjectName(run, 'my-app') // 'my-app-2'
 */
export async function freeProjectName(run: DockerRun, base: string): Promise<string | undefined> {
  for (let number = 2; number <= MAX_NAME_ATTEMPTS; number += 1) {
    const candidate = `${base}-${number}`
    const found = await findLeftovers(run, candidate)
    if (found === undefined) return undefined
    if (!hasLeftovers(found)) return candidate
  }
  return undefined
}

/**
 * Mark the project's Compose name as not claimed yet (written with every NEW `.env` in Docker
 * mode). Returns the file to write, for the installer's all-or-nothing file transaction.
 *
 * @example
 * leftoverCheckFile() // { path: '.strutvane/local/docker-name-unclaimed', content: 'Setup checks ...' }
 */
export function leftoverCheckFile(): { path: string; content: string } {
  return { path: LEFTOVER_CHECK_FILE.join('/'), content: LEFTOVER_CHECK_TEXT }
}

/** Write the marker into an existing project (a restored `.env`). */
export function markNameUnclaimed(directory: string): void {
  const path = join(directory, ...LEFTOVER_CHECK_FILE)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, LEFTOVER_CHECK_TEXT)
}

/**
 * The record of which folder this project's Docker name belongs to (git-ignored machine state,
 * path parts inside the project). The app's `strut.js` reads it: a start from another folder
 * (a copy, `cp -r shop shop-v2`, carries `.env` and this file along) is asked whether it was
 * moved or copied before it touches the data, and a delete needs the name typed unless the name
 * was generated for this very folder. Shared with strutvane-skeleton (`NAME_RECORD`).
 */
export const NAME_RECORD_FILE: readonly string[] = Object.freeze([
  '.strutvane',
  'local',
  'docker-name.json',
])

/**
 * Record that `name` was generated for this folder (its real path).
 *
 * @example
 * writeNameRecord('C:/code/my-app', 'my-app-3fa91c')
 */
export function writeNameRecord(directory: string, name: string): void {
  let folder = resolve(directory)
  try {
    folder = realpathSync.native(directory)
  } catch {
    // Keep the resolved path: the folder exists (setup runs in it), so this is only a fallback.
  }
  const path = join(directory, ...NAME_RECORD_FILE)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, `${JSON.stringify({ name, folder, generated: true }, null, 2)}\n`)
}

/**
 * The name is claimed: record it for this folder (it was generated: a new `.env`), and remove
 * the marker, so the check never runs for this project again.
 */
function markNameClaimed(directory: string): void {
  const name = envValue(directory, 'COMPOSE_PROJECT_NAME')
  if (name !== undefined && name !== '') writeNameRecord(directory, name)
  rmSync(join(directory, ...LEFTOVER_CHECK_FILE), { force: true })
}

/** What the user chose. */
type Choice3 = 'remove' | 'rename' | 'stop'

/**
 * Claim this project's Compose name before the first `compose up`. Returns `undefined` when the
 * containers may start (under the name now in `.env`), or the step's outcome when they may not
 * (Docker did not answer, removal failed, or the user chose Stop).
 *
 * @example
 * const blocked = await claimComposeName(context)
 * if (blocked !== undefined) return blocked
 */
export async function claimComposeName(context: StepContext): Promise<StepOutcome | undefined> {
  const problem = composeNameProblem(composeName(context))
  if (problem !== undefined) {
    return failed(
      'command-failed',
      problem,
      'Give the project a valid name of its own, keeping its data: node strut services:rename --yes, then run: npm run setup',
    )
  }
  if (!existsSync(join(context.directory, ...LEFTOVER_CHECK_FILE))) return undefined
  const run: DockerRun = (args) =>
    context.spawn({
      command: context.dockerCommand,
      args,
      cwd: context.directory,
      logFile: context.logFile,
    })
  const project = composeName(context)
  const found = await findLeftovers(run, project, context.directory)
  if (found === undefined) return dockerSilent(context)
  if (!hasLeftovers(found)) {
    markNameClaimed(context.directory)
    return undefined
  }
  const listed = describeLeftovers(found)
  const choice = await chooseWhatToDo(context, project, found, listed)
  if (choice === 'stop') {
    return {
      status: 'skipped',
      reason: `Stopped: Docker already holds data named ${project} (${listed.join('; ')}). Nothing was deleted. Set another COMPOSE_PROJECT_NAME in .env${belongsElsewhere(found) ? '' : ` (or, if no project uses that data: ${printable(found)})`}, then run: npm run setup`,
    }
  }
  if (choice === 'remove' && !belongsElsewhere(found))
    return removeAndClaim(context, run, project, found)
  const fresh = await freeProjectName(run, project)
  if (fresh === undefined) {
    return failed(
      'command-failed',
      `No free Docker project name was found after ${project}-${MAX_NAME_ATTEMPTS}.`,
      `Set COMPOSE_PROJECT_NAME in .env to a name of your own, then run: npm run setup  (full log: ${context.logFile})`,
    )
  }
  writeEnvFile(
    context.directory,
    '.env',
    setEnvValue(readEnvFile(context.directory), 'COMPOSE_PROJECT_NAME', fresh),
  )
  markNameClaimed(context.directory)
  context.reporter.warn(
    belongsElsewhere(found)
      ? `Docker data named ${project} belongs to another project (${listed.join('; ')}). It was left untouched: this project uses the Docker name ${fresh} instead (COMPOSE_PROJECT_NAME in .env).`
      : `Docker data named ${project} was found (${listed.join('; ')}); it may belong to a project that was moved. It was left untouched: this project uses the Docker name ${fresh} instead (COMPOSE_PROJECT_NAME in .env). If it is not used: ${printable(found)}`,
  )
  return undefined
}

/** The removal commands as one line to copy. */
function printable(found: Leftovers): string {
  return removalCommands(found)
    .map((args) => `docker ${args.join(' ')}`)
    .join('; ')
}

/**
 * Interactive: show what was found and whose it may be, then ask; "Use a different project name"
 * is always the default, and "Remove it" is only offered when no container says the data is
 * another project's. Without a terminal: rename, never delete.
 */
async function chooseWhatToDo(
  context: StepContext,
  project: string,
  found: Leftovers,
  listed: readonly string[],
): Promise<Choice3> {
  const prompter = context.prompter
  if (prompter === undefined) return 'rename'
  const elsewhere = belongsElsewhere(found)
  const folders = found.folders ?? []
  prompter.note(
    `Docker data named ${project}`,
    elsewhere
      ? [
          `Another project uses the Docker name ${project}${folders.length > 0 ? ` (made in ${folders.map(printableLine).join(', ')})` : ''}:`,
          ...listed.map((line) => `  ${line}`),
          'It is not removed. This project gets a name of its own.',
        ]
      : [
          `Docker holds data named ${project}. It may belong to a project that was moved (which still uses it):`,
          ...listed.map((line) => `  ${line}`),
          'Remove it only if you know it is not used. "Remove it" deletes exactly these (database data too), with:',
          ...removalCommands(found).map((args) => `  docker ${args.join(' ')}`),
        ],
  )
  const rename: Choice<Choice3> = {
    value: 'rename',
    label: 'Use a different project name',
    hint: `keeps that data; this project gets ${project}-2 or the next free name`,
  }
  const stop: Choice<Choice3> = {
    value: 'stop',
    label: 'Stop',
    hint: 'change nothing; setup stays unfinished',
  }
  const options: readonly Choice<Choice3>[] = elsewhere
    ? [rename, stop]
    : [
        rename,
        { value: 'remove', label: 'Remove it', hint: 'deletes the items listed above' },
        stop,
      ]
  const answer = await prompter.select({
    id: 'leftovers',
    message: elsewhere
      ? `Another project uses the Docker name ${project}. Use a different name for this project, or stop?`
      : `Docker data named ${project} was found (${found.volumes.length > 0 ? `volumes ${found.volumes.join(', ')}` : `containers ${found.containers.join(', ')}`}); it may belong to a moved project. Use a different project name, remove it, or stop?`,
    options,
    initialValue: 'rename',
  })
  return answer === CANCEL ? 'stop' : answer
}

/** "Remove it": delete exactly the listed items, then check that the name is really free. */
async function removeAndClaim(
  context: StepContext,
  run: DockerRun,
  project: string,
  found: Leftovers,
): Promise<StepOutcome | undefined> {
  for (const args of removalCommands(found)) {
    const result = await run(args)
    // A network that is already gone is fine; containers and volumes must go.
    if (result.code !== 0 && args[0] !== 'network') {
      return failed(
        'command-failed',
        `The leftover Docker data could not be removed (docker ${args.slice(0, 2).join(' ')} exited with ${result.code}).`,
        `Remove it yourself (${printable(found)}), or set another COMPOSE_PROJECT_NAME in .env, then choose Retry (full log: ${context.logFile})`,
        lastLines(result.output, 5),
      )
    }
  }
  const after = await findLeftovers(run, project, context.directory)
  if (after === undefined) return dockerSilent(context)
  if (hasLeftovers(after)) {
    return failed(
      'command-failed',
      `Docker still holds data named ${project} after the removal (${describeLeftovers(after).join('; ')}).`,
      `Something recreated it. Stop that program, or set another COMPOSE_PROJECT_NAME in .env, then choose Retry (full log: ${context.logFile})`,
    )
  }
  markNameClaimed(context.directory)
  context.reporter.info(
    `Removed the leftover Docker data of the earlier project named ${project} (${describeLeftovers(found).join('; ')}).`,
  )
  return undefined
}

/** Docker passed its health checks a moment ago but would not list its objects. */
function dockerSilent(context: StepContext): StepOutcome {
  return failed(
    'command-failed',
    'Docker did not list its containers and volumes, so setup cannot tell whether an earlier project left data under this name.',
    `Check that Docker Desktop is running, then choose Retry (full log: ${context.logFile})`,
  )
}
