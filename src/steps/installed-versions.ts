/**
 * After npm: are the installed Strutvane packages at least the versions this installer release
 * was built for ({@link MINIMUM_VERSIONS})? Defence in depth for acceptance I-04.
 *
 * Why npm alone is not enough: `npm install` keeps any installed version that satisfies the
 * range in package.json. A `node_modules` left from an earlier project (in Docker mode a named
 * volume, which outlives the project folder) held framework 0.5.1, which satisfies `^0.5.0`, so
 * npm printed "up to date" and the new app ran an old CLI. Naming the package explicitly
 * (`npm install @strutvane/framework@^0.5.0`) makes npm resolve the range again and take the
 * newest matching release; npm then records that release's `^x.y.z` in package.json.
 *
 * A lockfile is no protection either (acceptance I-06): npm wrote package-lock.json from that old
 * node_modules, so even after the volume was removed `npm ci` installed 0.5.1 again. So the
 * update names `<package>@^<minimum>`, which rewrites package.json and the lockfile too.
 *
 * Failure scenarios, each handled:
 * - a version cannot be read (no package, odd output): not counted as stale; npm said the install
 *   worked, and the next steps report a really missing package plainly;
 * - still too old after the update (a registry mirror behind npm, an npm that kept the old copy):
 *   the step fails and names what to delete (the Docker volume, or `node_modules`);
 * - package.json names a local copy or pins an older release: not checked (see
 *   {@link checkedPackages}).
 *
 * @module
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { uniqueComposeName } from '../names.ts'
import { satisfiesRange } from '../semver-range.ts'
import { lastLines } from '../spawn.ts'
import { NODE_MODULES_VOLUME } from '../templates/compose.ts'
import { MINIMUM_VERSIONS } from '../version.ts'
import { execInApp } from './compose.ts'
import { envValue } from './env-io.ts'
import { failed, type StepContext, type StepOutcome } from './types.ts'

/** One package below its minimum. */
export interface StalePackage {
  readonly name: string
  readonly installed: string
  readonly minimum: string
}

/** A package name npm accepts (the only thing ever handed to the version probe). */
const PACKAGE_NAME = /^(@[a-z0-9._-]+\/)?[a-z0-9._-]+$/

/**
 * Reads `node_modules/<name>/package.json` versions inside the app container, where the
 * `node_modules` volume lives (the host never sees it). Prints one JSON object; an unreadable
 * package is `null`. The names arrive as one JSON argument, never as code.
 */
const PROBE = [
  "const fs = require('node:fs')",
  'const out = {}',
  'for (const name of JSON.parse(process.argv[1])) {',
  "  try { out[name] = JSON.parse(fs.readFileSync('node_modules/' + name + '/package.json', 'utf8')).version }",
  '  catch { out[name] = null }',
  '}',
  "process.stdout.write(JSON.stringify(out) + '\\n')",
].join('\n')

/**
 * The Strutvane packages of this app that have a minimum: its package.json dependencies that
 * appear in {@link MINIMUM_VERSIONS}, with the range package.json declares. Only a registry range
 * that ADMITS the minimum counts: a `file:` copy (`STRUT_LOCAL_PACKAGES`), a pin to an older
 * release or another release line is the developer's explicit choice, and naming the range again
 * could never reach the minimum anyway.
 *
 * @example
 * checkedPackages('C:/code/my-app') // [{ name: '@strutvane/framework', range: '^0.5.0' }, ...]
 */
export function checkedPackages(directory: string): { name: string; range: string }[] {
  let manifest: unknown
  try {
    manifest = JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8'))
  } catch {
    return []
  }
  if (typeof manifest !== 'object' || manifest === null) return []
  const found: { name: string; range: string }[] = []
  for (const field of ['dependencies', 'devDependencies']) {
    const deps: unknown = Reflect.get(manifest, field)
    if (typeof deps !== 'object' || deps === null || Array.isArray(deps)) continue
    for (const [name, range] of Object.entries(deps)) {
      if (
        typeof range === 'string' &&
        PACKAGE_NAME.test(name) &&
        satisfiesRange(MINIMUM_VERSIONS[name] ?? '', range) &&
        !found.some((entry) => entry.name === name)
      )
        found.push({ name, range })
    }
  }
  return found
}

/**
 * Parse the probe's output: the last line that is a JSON object of name → version string.
 * Anything else answers an empty map (unknown, never "stale").
 *
 * @example
 * parseProbe('{"@strutvane/framework":"0.5.1"}\n') // Map { '@strutvane/framework' => '0.5.1' }
 */
export function parseProbe(output: string): Map<string, string> {
  const versions = new Map<string, string>()
  const line = output
    .split(/\r?\n/)
    .map((text) => text.trim())
    .filter((text) => text.startsWith('{'))
    .at(-1)
  if (line === undefined) return versions
  let parsed: unknown
  try {
    parsed = JSON.parse(line)
  } catch {
    return versions
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return versions
  for (const [name, version] of Object.entries(parsed)) {
    if (typeof version === 'string') versions.set(name, version)
  }
  return versions
}

/**
 * The packages installed below their minimum. A version the parser does not understand (a
 * pre-release, garbage) counts as stale only when it is a plain `x.y.z` below the floor.
 *
 * @example
 * stalePackages(new Map([['@strutvane/framework', '0.5.1']])) // [{ name: '@strutvane/framework', installed: '0.5.1', minimum: '0.5.4' }]
 */
export function stalePackages(
  installed: ReadonlyMap<string, string>,
  minimums: Readonly<Record<string, string>> = MINIMUM_VERSIONS,
): StalePackage[] {
  const stale: StalePackage[] = []
  for (const [name, version] of installed) {
    const minimum = minimums[name]
    if (minimum === undefined || !/^\d+\.\d+\.\d+$/.test(version)) continue
    if (!satisfiesRange(version, `>=${minimum}`)) stale.push({ name, installed: version, minimum })
  }
  return stale
}

/**
 * Read the installed versions: inside the app container in Docker mode, else from disk. A package
 * that is missing or unreadable is absent from the map.
 *
 * @example
 * await installedVersions(context, ['@strutvane/framework']) // Map { '@strutvane/framework' => '0.5.4' }
 */
export async function installedVersions(
  context: StepContext,
  names: readonly string[],
): Promise<Map<string, string>> {
  if (context.options.docker) {
    const result = await execInApp(context, ['node', '-e', PROBE, JSON.stringify(names)])
    return result.code === 0 ? parseProbe(result.output) : new Map()
  }
  const versions = new Map<string, string>()
  for (const name of names) {
    try {
      const manifest: unknown = JSON.parse(
        readFileSync(join(context.directory, 'node_modules', name, 'package.json'), 'utf8'),
      )
      const version =
        typeof manifest === 'object' && manifest !== null
          ? Reflect.get(manifest, 'version')
          : undefined
      if (typeof version === 'string') versions.set(name, version)
    } catch {
      // Not installed or unreadable: unknown, never "stale".
    }
  }
  return versions
}

/** `npm install <name>@<range>…` (scripts off, like the main install), in the container or here. */
function updateExplicitly(context: StepContext, npmCli: string, specs: readonly string[]) {
  const args = ['install', '--ignore-scripts', '--no-audit', '--no-fund', ...specs]
  if (context.options.docker) return execInApp(context, ['npm', ...args])
  return context.spawn({
    command: context.execPath,
    args: [npmCli, ...args],
    cwd: context.directory,
    logFile: context.logFile,
  })
}

/** `@strutvane/framework 0.5.1 (needs 0.5.4 or newer)`, joined. */
function listStale(stale: readonly StalePackage[]): string {
  return stale
    .map((entry) => `${entry.name} ${entry.installed} (needs ${entry.minimum} or newer)`)
    .join(', ')
}

/**
 * Make sure no core-train package is older than this installer expects. Returns `updated`
 * (packages moved up, for the step's message) or the failed outcome.
 *
 * @example
 * const checked = await ensureMinimumVersions(context, npmCli)
 * if ('failure' in checked) return checked.failure
 */
export async function ensureMinimumVersions(
  context: StepContext,
  npmCli: string,
): Promise<{ readonly updated: readonly StalePackage[] } | { readonly failure: StepOutcome }> {
  const packages = checkedPackages(context.directory)
  if (packages.length === 0) return { updated: [] }
  const names = packages.map((entry) => entry.name)
  const stale = stalePackages(await installedVersions(context, names))
  if (stale.length === 0) return { updated: [] }
  context.reporter.warn(
    `Installed packages are older than this installer needs: ${listStale(stale)}. They came from an earlier install (an old node_modules, or package-lock.json pinning them); updating them...`,
  )
  // `^<minimum>`: npm resolves it against the registry (ignoring the old copy and the lockfile
  // entry that pinned it, I-06), takes the newest matching release, and writes that range into
  // package.json and the lockfile, so a later `npm ci` cannot go back. The declared range admits
  // the minimum (checkedPackages), so this stays on the same release line.
  const specs = stale.map((entry) => `${entry.name}@^${entry.minimum}`)
  const result = await updateExplicitly(context, npmCli, specs)
  const still = result.code === 0 ? stalePackages(await installedVersions(context, names)) : stale
  if (result.code === 0 && still.length === 0) return { updated: stale }
  return {
    failure: failed(
      'install-failed',
      `These packages are still older than this installer needs: ${listStale(still)}.`,
      `${removeHint(context)} (full log: ${context.logFile})`,
      result.code === 0 ? [] : lastLines(result.output, 10),
    ),
  }
}

/**
 * Is a recorded install still there (acceptance I-05)? `undefined` when the framework is installed
 * and nothing is below its minimum; otherwise why not, in one sentence. A probe that gets no
 * answer counts as "missing": re-installing is always safe (npm is idempotent).
 *
 * @example
 * await installStillThere(context) // "The app's packages are missing from node_modules ..."
 */
export async function installStillThere(context: StepContext): Promise<string | undefined> {
  const names = [
    ...new Set(['@strutvane/framework', ...checkedPackages(context.directory).map((e) => e.name)]),
  ]
  const versions = await installedVersions(context, names)
  const where = context.options.docker
    ? 'the app container (its node_modules volume was removed or replaced?)'
    : 'node_modules (deleted?)'
  if (!versions.has('@strutvane/framework'))
    return `The app's packages are missing from ${where}: installing them again.`
  const stale = stalePackages(versions)
  if (stale.length > 0)
    return `Installed packages are older than this installer needs (${listStale(stale)}): installing again.`
  return undefined
}

/** Where the stale copies live, and how to delete them. */
function removeHint(context: StepContext): string {
  if (!context.options.docker) return 'Delete the node_modules folder, then run: npm run setup'
  const project =
    envValue(context.directory, 'COMPOSE_PROJECT_NAME') ??
    uniqueComposeName(context.options.name, context.directory)
  return `They live in the Docker volume ${project}_${NODE_MODULES_VOLUME}. Delete it: node strut services:down, then docker volume rm ${project}_${NODE_MODULES_VOLUME}, then run: npm run setup`
}
