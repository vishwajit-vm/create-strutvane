/**
 * Labels for the Docker resources the real-Docker tests start, and the rules that decide which
 * of them may be removed (issue #26). Pure functions only: no Docker, no file system, no clock.
 * The Docker side is `test-stacks-docker.ts`; the hook that labels the installer's own
 * `docker compose` calls is `compose-label-hook.ts`.
 *
 * Why labels: an interrupted test run (Ctrl+C, a killed process, a cancelled CI job) used to
 * leave its `s13-<db>-*` Compose projects running. Each keeps a Docker network, and after a few
 * interrupted runs Docker has no address pools left, so every later Docker test on the computer
 * fails, other projects' included. A label set by the test itself is the only safe way to find
 * them again: names can be copied by anyone, a label we write is ours.
 *
 * The rules (never relaxed):
 * - a resource is ours only when it carries {@link TEST_LABEL} = {@link TEST_LABEL_VALUE};
 *   anything without it (other projects, `s13own-*`, a stack an older version of these tests
 *   started) is never touched;
 * - a run removes what carries its own {@link RUN_LABEL};
 * - a resource of an EARLIER run is removed only when its {@link FOLDER_LABEL} folder no longer
 *   exists AND it is older than {@link STALE_AFTER_MS}. Anything we cannot read (no folder label,
 *   a date we cannot parse) is kept: fail closed.
 *
 * @module
 */

/** The fixed label every resource these tests start carries. */
export const TEST_LABEL = 'strutvane.test'

/** The value of {@link TEST_LABEL}: which repository's tests made the resource. */
export const TEST_LABEL_VALUE = 'create-strutvane'

/** The label naming the test run (one `vitest run`) that made the resource. */
export const RUN_LABEL = 'strutvane.test-run'

/** The label holding the folder the resource belongs to (the Compose working folder). */
export const FOLDER_LABEL = 'strutvane.test-folder'

/** The environment variable that hands the run id to child processes (and the label hook). */
export const RUN_ID_ENV = 'STRUT_TEST_RUN_ID'

/**
 * The folder (in the temp folder) where the label hook keeps its Compose override files. The
 * global setup removes it when the run ends, because test/support/run-hygiene.ts fails a run that
 * leaves anything in its temp folder.
 */
export const LABELS_FOLDER = 'create-strutvane-e2e-labels'

/** How old a resource of an earlier run must be before the next run may remove it: 6 hours. */
export const STALE_AFTER_MS: number = 6 * 60 * 60 * 1000

/** A run id: lowercase letters and digits in `-`-separated groups, at most 48 characters. */
const RUN_ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/**
 * Is this a run id {@link newRunId} could have made? Only such ids are put in labels, file
 * names and `--filter` arguments.
 *
 * @example
 * isRunId('k3f-m2x9q1-ab12') // true
 * isRunId('a b') // false
 */
export function isRunId(value: string | undefined): value is string {
  return value !== undefined && value.length <= 48 && RUN_ID_PATTERN.test(value)
}

/**
 * A new run id: the process id, the time and a random part, all base 36, so two runs on one
 * computer (two worktrees, say) never share one.
 *
 * @example
 * newRunId(4242, Date.now(), Math.random) // '39u-mj5x0k2a-8f3k'
 */
export function newRunId(pid: number, now: number, random: () => number): string {
  const part = Math.floor(random() * 36 ** 4)
    .toString(36)
    .padStart(4, '0')
  return `${pid.toString(36)}-${now.toString(36)}-${part}`
}

/**
 * The labels for one resource of a run.
 *
 * @example
 * testLabels('k3f-m2x9q1-ab12', '/tmp/run/s13-sqlite-x/docker')
 * // { 'strutvane.test': 'create-strutvane', 'strutvane.test-run': 'k3f-…', 'strutvane.test-folder': '/tmp/…' }
 */
export function testLabels(runId: string, folder: string): Readonly<Record<string, string>> {
  if (!isRunId(runId)) throw new Error(`Not a test run id: ${JSON.stringify(runId)}`)
  return Object.freeze({
    [TEST_LABEL]: TEST_LABEL_VALUE,
    [RUN_LABEL]: runId,
    [FOLDER_LABEL]: folder,
  })
}

/**
 * `--label key=value` flags for `docker run` / `docker build`.
 *
 * @example
 * labelFlags({ a: 'b' }) // ['--label', 'a=b']
 */
export function labelFlags(labels: Readonly<Record<string, string>>): string[] {
  return Object.entries(labels).flatMap(([key, value]) => ['--label', `${key}=${value}`])
}

/** A plain object (not an array, not null)? */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** The keys of `section` in a resolved Compose model whose entries are not `external`. */
function ownEntries(model: Record<string, unknown>, section: string): string[] {
  const entries = model[section]
  if (!isRecord(entries)) return []
  return Object.entries(entries)
    .filter(([, entry]) => !(isRecord(entry) && entry['external'] === true))
    .map(([key]) => key)
}

/**
 * The Compose override that puts `labels` on every service, network and volume of a project.
 * `model` is the output of `docker compose … config --format json` (parsed): only the keys are
 * read. External networks and volumes are left out (they belong to someone else, and Compose
 * cannot label them). Returns `undefined` when `model` is not a Compose model.
 *
 * Compose merges an override's `labels` into the base file's, so the base file (what users get)
 * stays exactly as the installer wrote it.
 *
 * @example
 * composeOverride({ services: { app: {} }, networks: { default: {} } }, { a: 'b' })
 * // { services: { app: { labels: { a: 'b' } } }, networks: { default: { labels: { a: 'b' } } }, volumes: {} }
 */
export function composeOverride(
  model: unknown,
  labels: Readonly<Record<string, string>>,
): Record<string, Record<string, { labels: Record<string, string> }>> | undefined {
  if (!isRecord(model) || !isRecord(model['services'])) return undefined
  const labelled = (keys: readonly string[]) =>
    Object.fromEntries(keys.map((key) => [key, { labels: { ...labels } }]))
  return {
    services: labelled(Object.keys(model['services'])),
    networks: labelled(ownEntries(model, 'networks')),
    volumes: labelled(ownEntries(model, 'volumes')),
  }
}

/** Where the global options of a `docker compose` call end, and the compose files it names. */
export interface ComposeCall {
  /** The arguments between `compose` and the subcommand (`-p x --env-file .env -f a.yaml`). */
  readonly globals: readonly string[]
  /** The compose files, in order, as given (relative to the call's folder). */
  readonly files: readonly string[]
  /** The index in the full argument list right after the last compose file. */
  readonly insertAt: number
}

/** Compose's global options that take a value as the next argument. */
const VALUE_OPTIONS = new Set([
  '-p',
  '--project-name',
  '-f',
  '--file',
  '--env-file',
  '--project-directory',
  '--profile',
  '--ansi',
  '--progress',
  '--parallel',
])

/**
 * Read a `docker compose …` argument list: its global options and compose files. `undefined`
 * when it is not a compose call or names no file with `-f` (then Compose would look for files on
 * its own, and the hook leaves the call alone).
 *
 * @example
 * composeCall(['compose', '-p', 'x', '-f', 'docker/compose.yaml', 'up', '-d'])
 * // { globals: ['-p', 'x', '-f', 'docker/compose.yaml'], files: ['docker/compose.yaml'], insertAt: 5 }
 */
export function composeCall(args: readonly string[]): ComposeCall | undefined {
  if (args[0] !== 'compose') return undefined
  const files: string[] = []
  let index = 1
  while (index < args.length) {
    const arg = args[index] ?? ''
    if (!arg.startsWith('-')) break // the subcommand
    const inline = /^(--file|--env-file|--project-name|--project-directory|--profile)=(.*)$/.exec(
      arg,
    )
    if (inline !== null) {
      if (inline[1] === '--file') files.push(inline[2] ?? '')
      index += 1
      continue
    }
    if (VALUE_OPTIONS.has(arg)) {
      const value = args[index + 1]
      if (value === undefined) return undefined
      if (arg === '-f' || arg === '--file') files.push(value)
      index += 2
      continue
    }
    index += 1 // a flag without a value (--dry-run, --compatibility)
  }
  if (files.length === 0) return undefined
  return { globals: args.slice(1, index), files, insertAt: index }
}

/**
 * The same `docker compose` call with one more compose file (the label override) after the
 * others. Calls that are not compose calls with `-f` come back unchanged.
 *
 * @example
 * withOverride(['compose', '-f', 'a.yaml', 'up'], '/tmp/labels.json')
 * // ['compose', '-f', 'a.yaml', '-f', '/tmp/labels.json', 'up']
 */
export function withOverride(args: readonly string[], overridePath: string): string[] {
  const call = composeCall(args)
  if (call === undefined) return [...args]
  return [...args.slice(0, call.insertAt), '-f', overridePath, ...args.slice(call.insertAt)]
}

/** The kinds of Docker resources the tests make. */
export type ResourceKind = 'container' | 'network' | 'volume' | 'image'

/** Removal order: containers first (they hold networks, volumes and images). */
export const RESOURCE_KINDS: readonly ResourceKind[] = Object.freeze([
  'container',
  'network',
  'volume',
  'image',
])

/** One Docker resource, as far as these rules need it. */
export interface DockerResource {
  readonly kind: ResourceKind
  /** The id (containers, networks, images) or name (volumes) `docker … rm` takes. */
  readonly id: string
  readonly labels: Readonly<Record<string, string>>
  /** Creation time in ms since the epoch, or `NaN` when Docker's date could not be read. */
  readonly created: number
}

/**
 * Docker's creation time (`2026-12-20T10:00:00.123456789+05:30`, nanoseconds and all) in ms;
 * `NaN` when it is not such a date.
 *
 * @example
 * parseCreated('2026-12-20T04:30:00.123456789Z') // 1797741000123
 */
export function parseCreated(text: unknown): number {
  if (typeof text !== 'string') return Number.NaN
  const match = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d+))?(Z|[+-]\d\d:\d\d)$/.exec(text.trim())
  if (match === null) return Number.NaN
  const fraction = (match[2] ?? '').padEnd(3, '0').slice(0, 3)
  return Date.parse(`${match[1]}.${fraction}${match[3]}`)
}

/** The string-valued labels of a label map from `docker inspect` (`null` → none). */
function stringLabels(value: unknown): Record<string, string> {
  if (!isRecord(value)) return {}
  return Object.fromEntries(
    Object.entries(value).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string',
    ),
  )
}

/**
 * Read `docker <kind> inspect` output (a JSON array) into resources. Entries without an id are
 * dropped; text that is not JSON gives an empty list.
 *
 * @example
 * parseInspect('volume', '[{"Name":"v","Labels":{"a":"b"},"CreatedAt":"2026-12-20T04:30:00Z"}]')
 */
export function parseInspect(kind: ResourceKind, json: string): DockerResource[] {
  let parsed: unknown
  try {
    parsed = JSON.parse(json)
  } catch {
    return []
  }
  if (!Array.isArray(parsed)) return []
  const resources: DockerResource[] = []
  for (const entry of parsed) {
    if (!isRecord(entry)) continue
    const config = isRecord(entry['Config']) ? entry['Config'] : {}
    const id = kind === 'volume' ? entry['Name'] : entry['Id']
    if (typeof id !== 'string' || id === '') continue
    const labels =
      kind === 'container' || kind === 'image'
        ? stringLabels(config['Labels'])
        : stringLabels(entry['Labels'])
    const created = parseCreated(kind === 'volume' ? entry['CreatedAt'] : entry['Created'])
    resources.push({ kind, id, labels, created })
  }
  return resources
}

/** Does this resource carry the fixed test label (and so belong to these tests)? */
export function isTestResource(resource: DockerResource): boolean {
  return resource.labels[TEST_LABEL] === TEST_LABEL_VALUE
}

/**
 * The resources of one run: the test label AND that run's label. Nothing else.
 *
 * @example
 * runResources(all, 'k3f-m2x9q1-ab12')
 */
export function runResources(
  resources: readonly DockerResource[],
  runId: string,
): DockerResource[] {
  if (!isRunId(runId)) return []
  return sortForRemoval(
    resources.filter(
      (resource) => isTestResource(resource) && resource.labels[RUN_LABEL] === runId,
    ),
  )
}

/**
 * May the next run remove this resource of an earlier run? Only when it carries the test label,
 * its folder (from {@link FOLDER_LABEL}) no longer exists, and it was made more than `maxAgeMs`
 * before `now`. A missing folder label or an unreadable date keeps it (fail closed).
 *
 * @example
 * isStale(resource, Date.now(), existsSync) // false while the folder exists
 */
export function isStale(
  resource: DockerResource,
  now: number,
  folderExists: (folder: string) => boolean,
  maxAgeMs: number = STALE_AFTER_MS,
): boolean {
  if (!isTestResource(resource)) return false
  const folder = resource.labels[FOLDER_LABEL]
  if (folder === undefined || folder === '') return false
  if (!Number.isFinite(resource.created) || now - resource.created <= maxAgeMs) return false
  return !folderExists(folder)
}

/**
 * Every resource {@link isStale} lets go, in removal order (containers, networks, volumes,
 * images).
 *
 * @example
 * staleResources(all, Date.now(), existsSync)
 */
export function staleResources(
  resources: readonly DockerResource[],
  now: number,
  folderExists: (folder: string) => boolean,
  maxAgeMs: number = STALE_AFTER_MS,
): DockerResource[] {
  return sortForRemoval(
    resources.filter((resource) => isStale(resource, now, folderExists, maxAgeMs)),
  )
}

/** Containers, then networks, then volumes, then images (stable within a kind). */
function sortForRemoval(resources: readonly DockerResource[]): DockerResource[] {
  return [...resources].sort(
    (a, b) => RESOURCE_KINDS.indexOf(a.kind) - RESOURCE_KINDS.indexOf(b.kind),
  )
}

/**
 * The `docker` arguments that remove one resource (a container with its anonymous volumes).
 *
 * @example
 * removalArgs({ kind: 'network', id: 'abc', labels: {}, created: 0 }) // ['network', 'rm', 'abc']
 */
export function removalArgs(resource: DockerResource): string[] {
  switch (resource.kind) {
    case 'container':
      return ['rm', '-f', '-v', resource.id]
    case 'network':
      return ['network', 'rm', resource.id]
    case 'volume':
      return ['volume', 'rm', '-f', resource.id]
    case 'image':
      return ['image', 'rm', '-f', resource.id]
  }
}

/**
 * The `docker` arguments that list the ids of every resource of one kind with the test label.
 * Docker does the first filtering; {@link isTestResource} checks again on the inspected labels.
 *
 * @example
 * listArgs('volume') // ['volume', 'ls', '-q', '--filter', 'label=strutvane.test=create-strutvane']
 */
export function listArgs(kind: ResourceKind): string[] {
  const filter = ['--filter', `label=${TEST_LABEL}=${TEST_LABEL_VALUE}`]
  switch (kind) {
    case 'container':
      return ['ps', '-a', '-q', '--no-trunc', ...filter]
    case 'network':
      return ['network', 'ls', '-q', '--no-trunc', ...filter]
    case 'volume':
      return ['volume', 'ls', '-q', ...filter]
    case 'image':
      return ['image', 'ls', '-q', '--no-trunc', ...filter]
  }
}

/**
 * The `docker` arguments that inspect resources of one kind.
 *
 * @example
 * inspectArgs('container', ['abc']) // ['container', 'inspect', 'abc']
 */
export function inspectArgs(kind: ResourceKind, ids: readonly string[]): string[] {
  return [kind, 'inspect', ...ids]
}

/** A run folder found under the runs folder, with the start time its `run.json` records. */
export interface RunFolder {
  readonly name: string
  /** ms since the epoch, or `NaN` when `run.json` is missing or unreadable. */
  readonly startedAt: number
}

/**
 * The run folders of earlier runs that may be deleted: a run-id name and a start more than
 * `maxAgeMs` before `now`. Unknown names and unreadable start times are kept.
 *
 * @example
 * staleRunFolders([{ name: 'k3f-m2x9q1-ab12', startedAt: 0 }], Date.now()) // ['k3f-m2x9q1-ab12']
 */
export function staleRunFolders(
  folders: readonly RunFolder[],
  now: number,
  maxAgeMs: number = STALE_AFTER_MS,
): string[] {
  return folders
    .filter(
      (folder) =>
        isRunId(folder.name) &&
        Number.isFinite(folder.startedAt) &&
        now - folder.startedAt > maxAgeMs,
    )
    .map((folder) => folder.name)
}
