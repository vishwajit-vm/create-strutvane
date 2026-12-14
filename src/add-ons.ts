/**
 * The catalogue add-ons a project picked (health, redis, social login, ...), and how setup runs
 * each one's installer.
 *
 * Why setup runs them (acceptance N-06, 2026-12-13): until 0.5.0 setup only added each add-on as a
 * dependency and the "Ready" box asked the developer to finish every one by hand with
 * `node strut add <package>`. That left picked add-ons installed but unused (no provider, no
 * config, no migrations), the lines repeated on every `npm run setup`, and one of them was wrong
 * (a package without an installer has nothing to finish). Now the migrate step runs
 * `node strut add <package> --yes` for each, the exact command a developer would type:
 * - for an installed package `add` only runs its installer, and prints "nothing else to do" for a
 *   package that has none, so the call is right for every add-on without reading its manifest;
 * - installers are idempotent (devkit `checkIdempotent`), so a retry, a resumed setup or a fresh
 *   clone runs them again safely, and the order between add-ons does not matter (sorted here only
 *   so logs are stable);
 * - `--yes` takes each installer's defaults instead of waiting on a prompt nobody sees;
 * - answers the installer understands are passed as its own flags (social login: `--providers`,
 *   acceptance D-12, where `--social github` gave a Google-only config; search: `--engine`, only
 *   when the engine was picked, so search's own default, the database, applies otherwise).
 *
 * The core train (framework, auth, ui, the designs) is never listed: setup wires it itself.
 *
 * @module
 */
import { answersOf, type ProjectOptions } from './options.ts'
import { projectPackages } from './question-registry.ts'
import { CORE_TRAIN } from './version.ts'

/** One add-on installer run: the package and the flags handed to its installer. */
export interface AddOnInstall {
  /** The npm package name, e.g. `@strutvane/health`. */
  readonly name: string
  /** Installer answers as flags (`--providers github`); usually none. */
  readonly flags: readonly string[]
}

/**
 * The add-on installers setup runs, sorted by package name.
 *
 * @example
 * addOnInstalls(options)
 * // [{ name: '@strutvane/health', flags: [] }, { name: '@strutvane/social-login', flags: ['--providers', 'github'] }]
 */
export function addOnInstalls(options: ProjectOptions): AddOnInstall[] {
  return projectPackages(answersOf(options))
    .filter((name) => !CORE_TRAIN.includes(name))
    .sort()
    .map((name) => ({ name, flags: installerFlags(name, options) }))
}

/** The answers one add-on's installer takes from the installer's own questions. */
function installerFlags(name: string, options: ProjectOptions): string[] {
  if (name === '@strutvane/social-login' && options.social.length > 0)
    return ['--providers', options.social.join(',')]
  const engine = searchEngine(options)
  if (name === '@strutvane/search' && engine !== undefined) return ['--engine', engine]
  return []
}

/**
 * The search engine picked for `@strutvane/search` (its `engine` follow-up), or undefined when
 * nobody picked one. Undefined leaves the choice to the add-on: since search 0.1.1 that is its
 * zero-setup `database` engine, unless `MEILISEARCH_HOST` is set. So the installer never sets
 * `MEILISEARCH_HOST` or starts a Meilisearch container unless Meilisearch was really chosen.
 *
 * @example
 * searchEngine(resolveOptions({ features: ['search'], featureOptions: { 'search.engine': 'meilisearch' } }, cwd)) // 'meilisearch'
 * searchEngine(resolveOptions({ features: ['search'] }, cwd)) // undefined
 */
export function searchEngine(options: ProjectOptions): string | undefined {
  return options.featureOptions['search.engine']
}
