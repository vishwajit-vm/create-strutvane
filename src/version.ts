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
 * Plain 0.x from 0.3.0 on (decision #137): `^0.6.0` accepts every later 0.6.x fix and never 0.7,
 * which may change the API (a 0.x minor is a breaking release in semver). The 0.6 core train
 * (framework, auth and ui 0.6.0) is the floor, so a new app never starts on 0.5: 0.6.0 stops
 * `node strut start` in production when `APP_URL` is not https (`APP_REQUIRE_HTTPS` is on unless
 * `false`; the generated `.env.example` documents it) and adds the RFC-0029 extension points the
 * add-ons use. (0.5.7 checked a production `APP_URL` at start but only logged; 0.5.6 reports a
 * login without rights as
 * `database_permission_denied` with the GRANT to run (acceptance B-14), which setup shows
 * (`steps/database-rights.ts`). Never name a version that is
 * not on npm yet. 0.5.0 brought the screens registry, query aggregates, `node strut
 * install:<name>` and the CSRF `Origin` check on API writes; its CLI refuses add-ons whose
 * `strutvane.compat` doesn't accept 0.5 (exit 7). (0.4.0 brought relations from model methods and
 * the include allow-list in `.strutvane/resources.json`, RFC-0009; 0.3.0 the mail manager,
 * `MailManagerToken`, that the skeleton's `app/providers/auth-mail.provider.ts` uses.)
 */
export const FRAMEWORK_RANGE = '^0.6.0'

/**
 * The @strutvane/auth range generated apps install: auth 0.6.0, the 0.6 core train (its framework
 * peer and `strutvane.compat` are `^0.6.0`, so auth 0.5 can't run on framework 0.6). 0.5.4
 * let team wildcards and `{ own: true }` grants reach generated resources once an app opts in
 * with `generatedResources: 'role-map'` in `config/auth.ts`, off by default). 0.5.3 added
 * `node strut auth:token:create`, the first API token without four hand-made HTTP calls
 * (acceptance B-16), which the "Ready" box and `config/api.ts` name; with `--team` the token
 * reaches that team's data (B-19).
 * Since 0.3.0 auth refuses to boot when `config/auth.ts` exists but `config/index.ts` never
 * registered it (the skeleton registers it), accepts personal access tokens on every route, and
 * serves its endpoints at `/api/auth` with no `version` in `config/api.ts`. It also has
 * `createFirstAdmin()`, `auth:migration`, team `owner` scopes and `node strut auth:user:password`,
 * which the seeder, the role map and the printed commands rely on.
 */
export const AUTH_RANGE = '^0.6.0'

/**
 * The @strutvane/ui range: ui 0.6.0, the 0.6 core train (it accepts framework 0.5 and 0.6).
 */
export const UI_RANGE = '^0.6.0'

/**
 * The range of the first-party designs. They stay on their 0.5 line: a 0.5.x patch widened their
 * `@strutvane/ui` peer to `^0.5.0 || ^0.6.0` and their `strutvane.compat` to accept framework 0.6,
 * so `^0.5.0` resolves to a design that installs next to ui 0.6.
 */
export const DESIGN_RANGE = '^0.5.0'

/**
 * The range written for each core-train package (blueprint §3.3 item 5): each is released with
 * this installer and always available, but they move at their own pace inside their line, so
 * each has the floor of its own newest release.
 *
 * @example
 * CORE_RANGES['@strutvane/ui'] // '^0.6.0'
 */
export const CORE_RANGES: Readonly<Record<string, string>> = Object.freeze({
  '@strutvane/framework': FRAMEWORK_RANGE,
  '@strutvane/auth': AUTH_RANGE,
  '@strutvane/ui': UI_RANGE,
  '@strutvane/design-crisp': DESIGN_RANGE,
  '@strutvane/design-vivid': DESIGN_RANGE,
})

/**
 * The framework version catalogue ranges are checked against: the lowest version
 * {@link FRAMEWORK_RANGE} accepts.
 */
export const FRAMEWORK_VERSION = '0.6.0'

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
  '@strutvane/design-crisp',
  '@strutvane/design-vivid',
])

/**
 * The oldest release of each core-train package this installer release was built and tested
 * with. Setup checks the installed versions against these after npm ran (acceptance I-04): a
 * `node_modules` left from an earlier project (Docker's named volume, reused under the same
 * Compose name) satisfied `^0.5.0` with framework 0.5.1, so `npm install` said "up to date" while
 * the app got an old CLI without `auth:migration`. Each floor must satisfy the range written into
 * apps (`test/install-versions.test.ts`), or setup could never reach it. Raise them with every
 * installer release; the versions below are the 0.6 core train.
 *
 * @example
 * MINIMUM_VERSIONS['@strutvane/framework'] // '0.6.0'
 */
export const MINIMUM_VERSIONS: Readonly<Record<string, string>> = Object.freeze({
  '@strutvane/framework': '0.6.0',
  '@strutvane/auth': '0.6.0',
  '@strutvane/ui': '0.6.0',
  '@strutvane/design-crisp': '0.5.0',
  '@strutvane/design-vivid': '0.5.0',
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

/** A database driver and the range written for it. */
export interface DriverPackage {
  readonly name: string
  readonly range: string
}

/**
 * Database drivers, as a caret range whose floor satisfies the framework's peer range. SQLite
 * needs none: the framework uses Node's built-in `node:sqlite`.
 *
 * Why a range, not an exact pin (acceptance 2026-12-29 A-01): the drivers are peers of
 * `@strutvane/framework`, which raises their floor for security advisories in a patch release.
 * Framework 0.5.9 asks for `mysql2 >=3.27.0`; the exact `3.24.6` written here made `npm install`
 * of every new MySQL app fail with ERESOLVE, since `^0.5.7` resolves to 0.5.9. A caret at the
 * peer's floor lets npm satisfy both. The app's lockfile still pins the installed version, and
 * its `.npmrc` (`min-release-age=1`) still holds a brand-new release back a day.
 * `test/driver-peers.test.ts` checks these against the published framework's peers, and must
 * agree with the vendored skeleton's ranges (`test/env-and-templates.test.ts`).
 *
 * @example
 * DRIVERS.mysql // { name: 'mysql2', range: '^3.27.0' }
 */
export const DRIVERS: Readonly<Record<'mysql' | 'postgres', DriverPackage>> = Object.freeze({
  mysql: Object.freeze({ name: 'mysql2', range: '^3.27.0' }),
  postgres: Object.freeze({ name: 'pg', range: '^8.23.1' }),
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
