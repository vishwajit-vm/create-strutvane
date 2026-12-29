/**
 * Every version the installer writes into a new app, in one place.
 *
 * Why one module: the generated `package.json`, `strutvane.json`, the catalogue's compatibility
 * check and the `--version` output must never disagree, and a release changes exactly these lines.
 *
 * @module
 */
import manifest from '../package.json' with { type: 'json' }

/**
 * The installer's own version, read from its package.json so `changeset version` is the only
 * place it changes.
 *
 * @example
 * VERSION // '1.0.0-next.0'
 */
export const VERSION: string = manifest.version

/**
 * The framework release generated apps depend on: the merged `@strutvane/framework`, which
 * absorbed core, contracts, cli and devkit (hub release/0.2/patches, B7). Generated apps name only
 * this package and the ones the answers bring, never an absorbed one.
 *
 * Plain 0.x from 0.3.0 on (decision #137): `^0.5.9` accepts every later 0.5.x fix and never 0.6,
 * which may change the API (a 0.x minor is a breaking release in semver). The floor is the newest
 * framework on npm when this installer was released (`npm view @strutvane/framework
 * dist-tags.latest` = 0.5.9, checked 2026-12-29 evening, with GitHub Release v0.5.9), so a new app
 * never starts on an older 0.5.x. 0.5.8 is the floor the pdf and mail-templates add-ons declare
 * (`^0.5.8`), so question 22 offers them only from 0.5.8 on, and 0.5.8 reports
 * `database_unreachable` and `database_login_failed` codes (issue #28, `steps/command-failure.ts`).
 * 0.5.7 checks a production `APP_URL` at start and has `APP_REQUIRE_HTTPS` (the generated
 * `.env.example` documents it); 0.5.6 reports a login without rights as
 * `database_permission_denied` with the GRANT to run (acceptance B-14), which setup shows
 * (`steps/database-rights.ts`). Never name a version that is
 * not on npm yet. 0.5.0 brought the screens registry, query aggregates, `node strut
 * install:<name>` and the CSRF `Origin` check on API writes; its CLI refuses add-ons whose
 * `strutvane.compat` doesn't accept 0.5 (exit 7). (0.4.0 brought relations from model methods and
 * the include allow-list in `.strutvane/resources.json`, RFC-0009; 0.3.0 the mail manager,
 * `MailManagerToken`, that the skeleton's `app/providers/auth-mail.provider.ts` uses.)
 */
export const FRAMEWORK_RANGE = '^0.5.9'

/**
 * The @strutvane/auth range generated apps install: the newest on npm, 0.5.7 (`npm view
 * @strutvane/auth dist-tags.latest`, checked 2026-12-29; what `^0.5.4` already resolved to, now
 * the floor because the catalogue snapshot lists it, `test/install-versions.test.ts`). 0.5.4 lets
 * team wildcards and `{ own: true }` grants reach generated resources once an app opts in with
 * `generatedResources: 'role-map'` in `config/auth.ts`, off by default. 0.5.3 added
 * `node strut auth:token:create`, the first API token without four hand-made HTTP calls
 * (acceptance B-16), which the "Ready" box and `config/api.ts` name; with `--team` the token
 * reaches that team's data (B-19). Its `strutvane.compat` and framework peer range accept 0.5.
 * Since 0.3.0 auth refuses to boot when `config/auth.ts` exists but `config/index.ts` never
 * registered it (the skeleton registers it), accepts personal access tokens on every route, and
 * serves its endpoints at `/api/auth` with no `version` in `config/api.ts`. It also has
 * `createFirstAdmin()`, `auth:migration`, team `owner` scopes and `node strut auth:user:password`,
 * which the seeder, the role map and the printed commands rely on.
 */
export const AUTH_RANGE = '^0.5.7'

/**
 * The @strutvane/ui range: its newest release is 0.5.2 (checked 2026-12-29), which accepts
 * framework 0.5.
 */
export const UI_RANGE = '^0.5.2'

/**
 * The range of the first-party designs (@strutvane/design-strata, design-crisp, design-vivid):
 * their newest release is 0.5.0 (checked 2026-12-29). Kept apart from {@link UI_RANGE} since ui
 * moved to 0.5.2 on its own: a design range of `^0.5.2` would name a version npm doesn't have.
 */
export const DESIGN_RANGE = '^0.5.0'

/**
 * The first-party design packages, all on the core train at {@link DESIGN_RANGE}. `options.ts`
 * `DESIGNS` says how each is offered (label, order, default); this list only says which packages
 * belong to the train, and a test keeps the two in step. Strata (2026-12-21, the default) leads.
 *
 * @example
 * DESIGN_PACKAGES[0] // '@strutvane/design-strata'
 */
export const DESIGN_PACKAGES: readonly string[] = Object.freeze([
  '@strutvane/design-strata',
  '@strutvane/design-crisp',
  '@strutvane/design-vivid',
])

/** Each design package with the same value, for the per-package tables below. */
function forEachDesign(value: string): Record<string, string> {
  return Object.fromEntries(DESIGN_PACKAGES.map((name) => [name, value]))
}

/**
 * The range written for each core-train package (blueprint §3.3 item 5): each is released with
 * this installer and always available, but they move at their own pace inside the 0.5 line, so
 * each has the floor of its own newest release.
 *
 * @example
 * CORE_RANGES['@strutvane/ui'] // '^0.5.2'
 */
export const CORE_RANGES: Readonly<Record<string, string>> = Object.freeze({
  '@strutvane/framework': FRAMEWORK_RANGE,
  '@strutvane/auth': AUTH_RANGE,
  '@strutvane/ui': UI_RANGE,
  ...forEachDesign(DESIGN_RANGE),
})

/**
 * The framework version catalogue ranges are checked against: the lowest version
 * {@link FRAMEWORK_RANGE} accepts.
 */
export const FRAMEWORK_VERSION = '0.5.9'

/**
 * The core train (blueprint §3.3 item 5): framework, auth, ui and the first-party designs are
 * released together with this installer, so they are always available and use one range. Every
 * other package comes from the catalogue.
 *
 * @example
 * CORE_TRAIN.includes('@strutvane/auth') // true
 */
export const CORE_TRAIN: readonly string[] = Object.freeze([
  '@strutvane/framework',
  '@strutvane/auth',
  '@strutvane/ui',
  ...DESIGN_PACKAGES,
])

/**
 * The oldest release of each core-train package this installer release was built and tested
 * with. Setup checks the installed versions against these after npm ran (acceptance I-04): a
 * `node_modules` left from an earlier project (Docker's named volume, reused under the same
 * Compose name) satisfied `^0.5.0` with framework 0.5.1, so `npm install` said "up to date" while
 * the app got an old CLI without `auth:migration`. Each floor must satisfy the range written into
 * apps (`test/install-versions.test.ts`), or setup could never reach it. Raise them with every
 * installer release; the versions below were the npm `latest` on 2026-12-29.
 *
 * @example
 * MINIMUM_VERSIONS['@strutvane/framework'] // '0.5.9'
 */
export const MINIMUM_VERSIONS: Readonly<Record<string, string>> = Object.freeze({
  '@strutvane/framework': '0.5.9',
  '@strutvane/auth': '0.5.7',
  '@strutvane/ui': '0.5.2',
  // Strata's first release is 0.5.0 (the core-train line), like Crisp's and Vivid's newest.
  ...forEachDesign('0.5.0'),
})

/**
 * Packages merged into `@strutvane/framework` (or split out of it) that must never appear in a
 * generated app: depending on one installs a second kernel, whose container tokens and error
 * classes do not match the framework's (integration finding C1).
 */
export const ABSORBED_PACKAGES: readonly string[] = Object.freeze([
  '@strutvane/core',
  '@strutvane/contracts',
  '@strutvane/cli',
  '@strutvane/devkit',
  '@strutvane/logs',
])

/** One pinned npm dependency. */
export interface PinnedPackage {
  readonly name: string
  readonly version: string
}

/**
 * Install scripts every generated app refuses, as package.json `"allowScripts"` entries.
 *
 * Why: the app's `.npmrc` sets `strict-allow-scripts`, so any dependency with an install script
 * that `allowScripts` does not cover fails the install or rebuild the moment scripts run (the
 * installer's `npm rebuild <allowlist>`, or a developer approving a package). The app's toolchain
 * (Vite, Vitest) pulls in `fsevents`, the macOS file-watching addon, whose install script only
 * rebuilds a native binary the package already ships prebuilt. On macOS every such rebuild failed
 * with ESTRICTALLOWSCRIPTS (other systems never install it: npm skips optional dependencies for
 * another `os`).
 *
 * Why a name-only `false` and not `"fsevents@2.3.3": false`: npm 11.19 pins approvals to a version
 * on purpose (you reviewed that release), but a refusal is name-only (what `npm deny-scripts`
 * writes) and covers every version. A pinned refusal would break again as soon as Vite moved to the
 * next fsevents release; refusing a script needs no review of the new version. Checked on
 * 2026-11-19 with npm 11.19.0 and the real fsevents 2.3.3 installed for darwin/arm64
 * (`--os=darwin --cpu=arm64`): no entry or `fsevents@2.3.2` fails, `"fsevents": false` installs.
 * `test/install-scripts.e2e.test.ts` repeats that check.
 */
export const REFUSED_INSTALL_SCRIPTS: Readonly<Record<string, false>> = Object.freeze({
  fsevents: false,
})

/**
 * Database drivers, pinned exactly (versions at least three days old when chosen). SQLite needs
 * none: the framework uses Node's built-in `node:sqlite`.
 */
export const DRIVERS: Readonly<Record<'mysql' | 'postgres', PinnedPackage>> = Object.freeze({
  mysql: Object.freeze({ name: 'mysql2', version: '3.24.6' }),
  postgres: Object.freeze({ name: 'pg', version: '8.23.1' }),
})

/** The test runner generated apps use (Vitest, decision #76), pinned exactly. */
export const VITEST: PinnedPackage = Object.freeze({ name: 'vitest', version: '5.1.0' })

/**
 * The npm dist-tag every printed `npm create strutvane@…` / `npx create-strutvane@…` command
 * names: `latest`, for pre-releases and releases alike.
 *
 * Why not `next` for a pre-release (what this installer printed up to 0.2.0-next.5): since hub
 * decision #131 (2026-11-19) every pre-1.0 release is published to `latest` (the synced release
 * workflow stages `next` versions as `latest` and never moves it backwards), and the stale
 * `next` dist-tags were removed from npm on 2026-12-01. A command that says `@next` now fails
 * with "No matching version found". Checked 2026-12-01 with `npm view create-strutvane
 * dist-tags`: only `latest` (0.2.0-next.5) and `reserved`. `test/printed-commands.test.ts`
 * fails if a printed command names any other tag.
 *
 * @example
 * `npm create strutvane@${DIST_TAG} my-app` // 'npm create strutvane@latest my-app'
 */
export const DIST_TAG = 'latest'
