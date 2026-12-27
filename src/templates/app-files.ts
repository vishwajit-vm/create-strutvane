/**
 * The app files the installer still writes itself, on top of the vendored strutvane-skeleton
 * (skeleton INSTALLER.md §4). The skeleton owns the app layout (bootstrap, routes, controllers,
 * the typed `defineConfig` files, the users table, model, policy, factory and seeders, the UI
 * entry); this module only has what depends on installer answers the skeleton does not know:
 *
 * - the two `answers`-mode files the skeleton names: `config/auth.ts` ({@link configAuth}) and
 *   `config/tenancy.ts` ({@link tenancyConfig});
 * - the answer-only configs (`config/api.ts`, `mail.ts`, `security.ts`, `monitoring.ts`,
 *   `permissions.ts`, `ai.ts`): plain data for packages that are not built yet;
 * - the first-admin seeder (until `node strut install:auth` writes it) and its place in
 *   `database.seeder.ts`;
 * - the answers of `config/ui.ts` that the skeleton's template does not take yet;
 * - the browser test of the "Vitest + Playwright" answer.
 *
 * Every function is pure: same options, same text.
 *
 * @module
 */

import { KIT_FEATURE_KEYS, type KitFeatures, kitFeatures, kitMarker } from '../auth-kit-features.ts'
import { authKitSpec } from '../auth-kits.ts'
import type { ProjectOptions } from '../options.ts'
import { authRoleMap, ROLE_PRESETS } from './auth-roles.ts'

/** A generated file: POSIX path relative to the project root, and its text. */
export interface GeneratedFile {
  readonly path: string
  readonly content: string
  /** Written with mode 0o755 on macOS and Linux (`strut.js`). */
  readonly executable?: boolean
}

/**
 * The installer-only app files for these options (the skeleton's files come separately).
 *
 * @example
 * installerAppFiles(options).map((f) => f.path) // ['config/api.ts', 'config/mail.ts', ...]
 */
export function installerAppFiles(options: ProjectOptions, apiPrefix: string): GeneratedFile[] {
  const files: GeneratedFile[] = [...answerConfigFiles(options, apiPrefix)]
  if (options.auth !== 'none')
    files.push({ path: 'database/seeders/admin.seeder.ts', content: ADMIN_SEEDER })
  if (options.testing === 'vitest-playwright')
    files.push({ path: 'tests/browser/home.spec.ts', content: BROWSER_TEST })
  // Without it, Vitest reads the UI's vite.config.ts (root: resources/ui) and finds no tests, so
  // `npm test` fails in every app with a UI. Belongs in the skeleton (follow-up in NEXT.md).
  if (options.ui !== undefined && options.testing !== 'none')
    files.push({ path: 'vitest.config.ts', content: VITEST_CONFIG })
  return files
}

const VITEST_CONFIG = `// The tests' settings (Vitest). This file wins over vite.config.ts, whose root is the React UI
// (resources/ui): without it Vitest would look for tests there and find none.
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    // A feature test migrates the test database in beforeAll (tests/support/test-database.ts). The
    // first run applies every migration, which on MySQL in Docker takes longer than Vitest's 10 s
    // default; a hook cut off there leaves a half-applied migration (MySQL commits each schema
    // change on its own). Two minutes covers a slow first run; a normal run takes seconds.
    hookTimeout: 120_000,
  },
})
`

/**
 * A config file whose values are plain data. JSON is valid TypeScript, and every value was
 * checked by resolveOptions, so nothing typed by the user can break out of the literal.
 */
function dataConfig(
  path: string,
  comment: string,
  data: Readonly<Record<string, unknown>>,
): GeneratedFile {
  return { path, content: `${comment.trim()}\nexport default ${JSON.stringify(data, null, 2)}\n` }
}

/**
 * The comment on top of `config/api.ts`, true for this app (acceptance B-18):
 * - only an app with a UI is told about `VITE_API_URL` (the UI's API base, read by Vite; an
 *   API-only app has no Vite at all);
 * - the token line says how a token is made: `node strut auth:token:create` (@strutvane/auth
 *   0.5.3+) when API tokens are on, nothing when they are off; without sign-in (the `none` auth
 *   kit, RFC-0030) it says what deny by default means there and how sign-in is added later.
 *
 * @example
 * apiConfigComment(apiOnlyOptions, '/api')
 * // "// The API (/api, the apiPrefix in bootstrap/app.ts: change both together).\n..."
 */
export function apiConfigComment(options: ProjectOptions, apiPrefix: string): string {
  const where =
    options.stack === 'full'
      ? `// The API (${apiPrefix}, the apiPrefix in bootstrap/app.ts). To move it, change both together and set
// VITE_API_URL in .env to the same path: the UI calls ${apiPrefix} while VITE_API_URL is unset.`
      : `// The API (${apiPrefix}, the apiPrefix in bootstrap/app.ts: change both together).`
  const version = `// version '': the prefix is the whole API base, nothing is added to it (so auth is at ${apiPrefix}/auth).`
  const tokens =
    options.auth === 'none'
      ? `// No sign-in (auth kit "none"): no accounts, so no API tokens. Deny by default stays: the generated
// model APIs refuse every request, and each route you write decides for itself. Sign-in later:
// npm install @strutvane/auth, then node strut install:auth.`
      : options.apiAccess === 'tokens'
        ? `// API tokens: node strut auth:token:create <email> --name <name> makes one for an account (printed
// once; ${options.teams ? "add --team <slug> to reach that team's data, " : ''}send it as Authorization: Bearer <token>).`
        : ''
  return [where, version, tokens].filter((line) => line !== '').join('\n')
}

/**
 * The config files that record installer answers for packages that are not built yet (the
 * packages read them when they arrive). Plain data, like `config/auth.ts` and
 * `config/tenancy.ts`: they are not `defineConfig` files and not in `config/index.ts`, so they
 * never read `process.env` and never take part in the boot-time validation.
 *
 * Cache, sessions and file storage are not here (INSTALLER.md §5, bug 7): the skeleton's typed
 * `config/cache.ts`, `session.ts` and `filesystems.ts` read `CACHE_STORE`, `SESSION_DRIVER` and
 * `FILESYSTEM_DISK` from `.env` (see `templates/env.ts`).
 */
function answerConfigFiles(options: ProjectOptions, apiPrefix: string): GeneratedFile[] {
  const files = [
    dataConfig('config/api.ts', apiConfigComment(options, apiPrefix), {
      prefix: apiPrefix,
      version: '',
      access: options.apiAccess,
      publicRoutes: [`${apiPrefix}/health`],
    }),
    dataConfig(
      'config/mail.ts',
      '// Mail. Development always uses Mailpit (Docker) or the log; this is the production mailer.',
      { production: options.mailer },
    ),
    dataConfig(
      'config/security.ts',
      `// Security profile. "strict": 2FA required for admins, breached-password check, 8-hour sessions,
// strict Content-Security-Policy and HSTS preload. "standard" keeps the safe defaults.`,
      { profile: options.securityProfile, activityHistory: options.activityLog },
    ),
    dataConfig(
      'config/monitoring.ts',
      '// Monitoring. "otel" exports traces and metrics with OpenTelemetry (endpoint from .env).',
      { exporter: options.monitoring, healthPage: options.monitoring === 'otel' },
    ),
  ]
  if (options.roles !== undefined) {
    files.push(
      dataConfig(
        'config/permissions.ts',
        `// The starting-roles answer (question 10), kept as a record. The roles themselves (where each
// is held and what each may do) are the role map in config/auth.ts: change them there.`,
        { preset: options.roles, roles: ROLE_PRESETS[options.roles] },
      ),
    )
  }
  if (options.aiProvider !== undefined) {
    files.push(
      dataConfig(
        'config/ai.ts',
        `// AI features. The provider's API key lives only in .env (the installer never asks for it).
// MCP: lets AI agents use the app under your policies and teams.`,
        { provider: options.aiProvider, mcpServer: options.mcpServer },
      ),
    )
  } else if (options.mcpServer) {
    files.push(
      dataConfig(
        'config/ai.ts',
        '// MCP: lets AI agents use the app under your policies and teams.',
        { mcpServer: true },
      ),
    )
  }
  return files
}

/**
 * `config/auth.ts` (the skeleton's `configAuth` generator). Sign-in settings (decision #26): the
 * features live here, written from the installer's answers, never in `AUTH_*` keys.
 *
 * The `features` block is the auth kit's switches (RFC-0030 §1.1, auth's own table through
 * `auth-kit-features.ts`), with the answers on top: the sign-in method, sign-up, teams, and in
 * Custom mode the security and API-access choices, so a kit is only where the answers start.
 * Every key is explicit (#28), unquoted and preceded by auth's marker comment, which is the shape
 * `node strut auth:kit` reads and edits. Plain data, so the file loads without the auth package.
 * It also holds the role map ({@link authRoleMap}): every role states its scope, team roles are
 * `scope: 'tenant'` with the reserved `owner` for a team's creator, and `admin` stays a platform
 * role (auth 0.2.0-next.2).
 *
 * Fails closed for the `none` kit, which has no `config/auth.ts` (the skeleton leaves it out).
 *
 * @example
 * configAuth(options) // "// Sign-in features ...\nexport default {\n  features: {\n    // Auth kit: full. ..."
 */
export function configAuth(options: ProjectOptions): string {
  const kit = authKitSpec(options.authKit).authKit
  if (kit === undefined)
    throw new Error('config/auth.ts is only written for an auth kit with sign-in, never for none')
  const has = (feature: string): boolean => options.security.some((picked) => picked === feature)
  const preset = kitFeatures(kit, {
    registration: has('registration'),
    teams: options.teams,
    method: options.auth === 'magic-link' ? 'email-link' : 'password',
  })
  const features: KitFeatures = {
    ...preset,
    // The answers win over the kit's preset (they start from it, so nothing changes unless a
    // Custom answer or a flag changed them).
    emailVerification: has('verification'),
    twoFactor: has('2fa'),
    passkeys: has('passkeys'),
    apiTokens: options.apiAccess === 'tokens',
    // Teams turn on tenancy and the tenant role map, so auth's switch must follow the answer on
    // every kit (basic and api leave it off in their preset).
    teams: options.teams,
  }
  const mode =
    options.auth === 'magic-link'
      ? '// Email link only: single-use links, valid 15 minutes, bound to the browser that asked.\n'
      : ''
  const rest = JSON.stringify(
    {
      passwords: { rejectCommon: true },
      // Client ids and secrets for these come from .env, never from this file.
      social: options.social,
      enterpriseSso: options.sso,
      // The role map: roles, where each is held (scope) and what each may do.
      ...authRoleMap(options),
    },
    null,
    2,
  )
  const switches = KIT_FEATURE_KEYS.map((key) => `    ${key}: ${features[key]},`).join('\n')
  return `// Sign-in features, read by @strutvane/auth and chosen in the installer. Change them here, not in
// .env: APP_KEY is the one root secret, and every signing and encryption key is derived from it.
// Plain data on purpose, so the file loads without the auth package.
// features: the auth kit's switches plus your answers. The kit (named in the first line inside
// features) is only a starting point: turn any switch on or off here. "screens" tells the UI
// whether to show the sign-in screens.
// passwords.rejectCommon: common passwords are refused (decision #142); false turns that off.
// passwords.min (default 12) and max (256) also go there.
${mode}//
${options.teams ? ROLES_COMMENT_TEAMS : ROLES_COMMENT}export default {
  features: {
    ${kitMarker(kit)}
${switches}
  },
${rest.slice(2)}
`
}

/** What every role map comment says: scopes, `admin` and the wildcard bounds. */
const ROLES_COMMENT_COMMON = `// Roles: what each role may do, on top of the policies in app/policies (a policy's deny always
// wins). Every role says where it is held, and a role without a scope is a platform role:
// - scope "global": a platform role, held outside teams. "admin" is the platform administrator
//   (the first admin from setup) and is never a team role.
// - scope "tenant": a team role, held inside one team.
// wildcardExclude lists the records no "*" pattern ever reaches (identity, access, teams, audit);
// grant those by exact name, like "user.view".
`

/** The role map comment of an app without teams. */
const ROLES_COMMENT = `${ROLES_COMMENT_COMMON}// Teams are off, so every role here is a platform role. If you turn teams on, give the roles
// team members hold scope "tenant" and add the reserved "owner" role (the team's creator):
//   "owner": { "scope": "tenant", "permissions": ["*"] }
`

/** The role map comment of an app with teams. */
const ROLES_COMMENT_TEAMS = `${ROLES_COMMENT_COMMON}// Teams are on: "admin" is the one platform role. Whoever creates a team holds the reserved
// "owner" role there (never a platform role); the people they invite hold your team roles. Inside
// a team, "*" patterns only reach team data (models with a tenantId column).
`

/**
 * `config/tenancy.ts` (the skeleton's `tenancyConfig` generator). Teams (decision #90):
 * `{ enabled, column }`, off unless the teams answer was yes, plus how a request picks its team.
 *
 * @example
 * tenancyConfig(options) // "// Teams: ...\nexport default { enabled: false, column: 'tenant_id' }"
 */
export function tenancyConfig(options: ProjectOptions): string {
  const how = !options.teams
    ? 'Teams are off. No command turns them on yet: that takes "enabled" here, the teams feature in config/auth.ts and a tenant_id column on team data.'
    : options.database === 'postgres'
      ? 'Isolation: the ORM tenant scope, plus PostgreSQL row-level security as a second lock.'
      : 'Isolation: the ORM tenant scope (PostgreSQL would add row-level security as a second lock).'
  const data: Record<string, unknown> = { enabled: options.teams, column: 'tenant_id' }
  if (options.tenantResolver !== undefined) data['resolver'] = options.tenantResolver
  return `// Teams: each customer company sees only its own data. ${how}
// \`node strut migrate\` and \`db:seed\` read this file directly, so keep it plain data.
// "resolver": how a request picks its team (the in-app team switcher, or the subdomain).
export default ${JSON.stringify(data, null, 2)}
`
}

/** One entry of `database.seeder.ts`'s call list: the class name and its file (no extension). */
interface SeederEntry {
  readonly name: string
  readonly file: string
}

const SEEDERS_START = '    // strut:seeders:start'
const SEEDERS_END = '    // strut:seeders:end'

/**
 * `database.seeder.ts` with the call list between the `strut:seeders` markers set for these
 * options (decision #104; `node strut make:migration --seeder` keeps that list later): the first
 * admin (with sign-in), then the skeleton's sample users (when sample data was chosen). The
 * imports follow the list, so the app type-checks with `noUnusedLocals`.
 *
 * Fails closed when the skeleton's file no longer has the markers or the import it starts from:
 * the vendoring check pins the file, so this only happens with a newer skeleton.
 *
 * @example
 * databaseSeeder(skeletonText, options)
 */
export function databaseSeeder(skeleton: string, options: ProjectOptions): string {
  const list: SeederEntry[] = []
  if (options.auth !== 'none') list.push({ name: 'AdminSeeder', file: 'admin' })
  if (options.sampleData) list.push({ name: 'UserSeeder', file: 'user' })
  const lines = skeleton.split('\n')
  const start = lines.indexOf(SEEDERS_START)
  const end = lines.indexOf(SEEDERS_END)
  const importAt = lines.findIndex((line) => line.startsWith('import UserSeeder from '))
  if (start === -1 || end !== start + 2 || importAt === -1) {
    throw new Error(
      'The skeleton database/seeders/database.seeder.ts no longer has the strut:seeders markers this installer edits. Vendor a matching skeleton or update the installer.',
    )
  }
  const imports = list.map((entry) => `import ${entry.name} from './${entry.file}.seeder.ts'`)
  const call = `    await call([${list.map((entry) => entry.name).join(', ')}])`
  return [
    ...lines.slice(0, importAt),
    ...imports,
    ...lines.slice(importAt + 1, start + 1),
    call,
    ...lines.slice(end),
  ].join('\n')
}

/**
 * The first admin (INSTALLER.md §5, bugs 1 and 6): seeders come from
 * `@strutvane/framework/database`, and `SeedContext.env` is the `APP_ENV` string, so the address
 * is read from the process environment (falling back to `.env`), never from `env[...]`. It calls
 * @strutvane/auth's driver-neutral `createFirstAdmin()` (auth 0.2.0-next.1), which needs auth's
 * tables: the migrate step copies auth's migrations (`node strut auth:migration`) before it runs
 * `migrate --seed`.
 *
 * Why the seeder looks like this:
 * - Seeding runs again (`node strut db:seed`, a fresh clone's `npm run setup`), and createFirstAdmin
 *   refuses a second admin with `first_admin_exists`: that one refusal is "already done", so the
 *   seeder skips. Every other refusal (`email_taken`, `validation_failed`, `auth_tables_missing`)
 *   fails the seed, with auth's message saying how to fix it.
 * - Setup hands over the password in STRUT_SEED_ADMIN_PASSWORD (environment only) and shows it
 *   once at the end. Run by hand, createFirstAdmin generates one; it is returned once and stored
 *   nowhere, so the seeder prints it right away, but only to an interactive terminal outside CI
 *   (acceptance N-09); elsewhere it prints the `auth:user:password` command instead.
 * - "Admin created:" / "Admin exists" lines are what the installer's migrate step reports.
 */
const ADMIN_SEEDER = `// The first admin (SEED_ADMIN_EMAIL in .env), created once by @strutvane/auth's createFirstAdmin().
// Development only: seeding stops for APP_ENV=production or staging. The password is never stored
// in .env: setup passes a one-time password to this seeder and shows it once; run by hand, auth
// generates one and this seeder prints it once, to a terminal only (never into a log or CI output).
// Either way, change it at the first sign-in.
// Needs auth's tables: node strut auth:migration copies their migrations (setup runs it for you).
import { existsSync } from 'node:fs'
import { createFirstAdmin, FirstAdminError } from '@strutvane/auth'
import { defineSeeder } from '@strutvane/framework/database'

/** SEED_ADMIN_EMAIL from the environment, else from .env (seeders run in the project root). */
function adminEmail(): string {
  if (process.env['SEED_ADMIN_EMAIL'] === undefined && existsSync('.env')) process.loadEnvFile('.env')
  return process.env['SEED_ADMIN_EMAIL'] ?? ''
}

/** The password setup hands over (environment only, never .env), if this run has one. */
function setupPassword(): { readonly password: string } | Record<string, never> {
  const password = process.env['STRUT_SEED_ADMIN_PASSWORD']
  return password === undefined || password === '' ? {} : { password }
}

export default defineSeeder({
  async run({ db, env }) {
    // \`env\` is APP_ENV (local, testing, staging or production), not the environment variables.
    if (env === 'production' || env === 'staging') return
    try {
      const admin = await createFirstAdmin(db, {
        name: 'Admin',
        email: adminEmail(),
        ...setupPassword(),
      })
      process.stdout.write(\`Admin created: \${admin.email}\\n\`)
      // Generated by auth and kept nowhere else. Printed only to a person at a terminal: output
      // that goes to a file, a pipe or CI is kept and shared, so there it says how to set one.
      if (admin.oneTimePassword !== undefined) {
        if (process.stdout.isTTY === true && process.env['CI'] === undefined)
          process.stdout.write(
            \`  One-time password (shown once, change it at the first sign-in): \${admin.oneTimePassword}\\n\`,
          )
        else
          process.stdout.write(
            \`  One-time password not printed (no terminal). Set one with: node strut auth:user:password \${admin.email}\\n\`,
          )
      }
    } catch (error) {
      // Seeding again: the first admin exists, and is left exactly as it is.
      if (error instanceof FirstAdminError && error.code === 'first_admin_exists') {
        process.stdout.write('Admin exists (unchanged)\\n')
        return
      }
      throw error
    }
  },
})
`

const BROWSER_TEST = `// Browser test (Playwright). Browsers download on the first: npm run test:e2e
export const homePage = '/'
`

/**
 * `config/ui.ts` with the answers the skeleton's template does not take yet (appearance, UI
 * languages, installable app, live updates). The template holds the defaults; a line changes
 * only when the answer differs, and a missing line stops the run (never a silently lost answer).
 *
 * @example
 * uiConfig(skeletonText, options)
 */
export function uiConfig(skeleton: string, options: ProjectOptions): string {
  const replace = (text: string, from: string, to: string): string => {
    if (!text.includes(from)) {
      throw new Error(
        `The skeleton config/ui.ts no longer has "${from.trim()}". Vendor a matching skeleton or update the installer.`,
      )
    }
    return text.replace(from, to)
  }
  const literal = (value: unknown): string =>
    JSON.stringify(value).replaceAll('"', "'").replaceAll(',', ', ')
  let text = replace(
    skeleton,
    "  appearance: 'system',\n",
    `  appearance: ${literal(options.appearance ?? 'system')},\n`,
  )
  text = replace(
    text,
    "  languages: ['en'],\n",
    `  languages: ${literal(options.uiLanguages ?? ['en'])},\n`,
  )
  const extra: string[] = []
  if (options.pwa === true)
    extra.push(
      '  /** Installable app (PWA): home-screen icon and an offline page. */',
      '  pwa: true,',
    )
  if (options.liveUpdates === true)
    extra.push(
      '  /** Live updates: tables refresh when someone else changes the data. */',
      '  liveUpdates: true,',
    )
  return extra.length === 0 ? text : replace(text, '\n}\n', `\n${extra.join('\n')}\n}\n`)
}
