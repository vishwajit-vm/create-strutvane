/**
 * Every choice a new project can make, its default, and the rules about which choices go together.
 *
 * Why one module: flags, interactive questions, the review screen and the resume command all end
 * in {@link resolveOptions}, and the question registry takes its defaults and "does this apply?"
 * rules from the helpers here, so nothing can disagree about a default or a rule.
 *
 * The question list itself (wording, order, groups, flags) lives in `question-registry.ts`.
 *
 * @module
 */
import { resolve } from 'node:path'
import {
  type AuthKit,
  type AuthKitSpec,
  authKitSpec,
  kitApiAccess,
  kitSecurity,
  kitsWithScreens,
} from './auth-kits.ts'
import {
  type Catalogue,
  type CatalogueEntry,
  installerCatalogue,
  offeredEntries,
  plannedRelease,
  resolveFollowUps,
} from './catalogue.ts'
import { envValueProblem } from './env-file.ts'
import { sqlIdentifier } from './names.ts'
import { validateProjectName } from './validate-name.ts'

/** How much the user wants to decide: 8 starred questions, or every question (blueprint §2.1). */
export const SETUP_MODES = ['recommended', 'custom'] as const
/** One of {@link SETUP_MODES}. */
export type SetupMode = (typeof SETUP_MODES)[number]

/** What kind of app to build: API + React UI, or the API alone. */
export const STACKS = ['full', 'api'] as const
/** One of {@link STACKS}. */
export type Stack = (typeof STACKS)[number]

/** The React UI starter: generated admin screens, or a blank React + Vite app. */
export const UI_STARTERS = ['admin', 'blank'] as const
/** One of {@link UI_STARTERS}. */
export type UiStarter = (typeof UI_STARTERS)[number]

/**
 * One design package: the look (colours, fonts, shell, component skins) that sits on top of
 * `@strutvane/ui`, which only brings behaviour.
 */
export interface DesignInfo {
  /** What the user types (`--design crisp`) and what `config/ui.ts` stores. */
  readonly value: string
  /** The npm package that ships this design. */
  readonly packageName: string
  /** The line shown in the question (74 characters or fewer, like every label). */
  readonly label: string
}

/**
 * The first-party designs (project lead decision, 2026-11-15). The FIRST entry is the default.
 *
 * Why one array: flags, the question, the review screen, the help text and the generated files
 * all read this list, so adding a future design is one new entry here and nothing else.
 */
/** One design name from {@link DESIGNS}, such as `'crisp'`. */
export type Design = 'crisp' | 'vivid'

export const DESIGNS: readonly (DesignInfo & { readonly value: Design })[] = Object.freeze([
  {
    value: 'crisp',
    packageName: '@strutvane/design-crisp',
    label: 'Crisp   Clean, minimal and business-first (recommended)',
  },
  {
    value: 'vivid',
    packageName: '@strutvane/design-vivid',
    label: 'Vivid   Colourful, modern dashboards',
  },
])
/** Just the design names, in order (`['crisp', 'vivid']`), for flag checks and help text. */
export const DESIGN_NAMES: readonly Design[] = Object.freeze(DESIGNS.map((design) => design.value))

/**
 * Everything known about one design.
 *
 * @example
 * designInfo('vivid').packageName // '@strutvane/design-vivid'
 */
export function designInfo(design: Design): DesignInfo {
  const found = DESIGNS.find((entry) => entry.value === design)
  // Unreachable while `Design` is derived from DESIGNS; kept so a bad cast fails loudly.
  if (found === undefined) throw new Error(`Unknown design "${design}"`)
  return found
}

/**
 * Another design to suggest in "how to switch" hints (the first other one in the list), or
 * `undefined` when only one design exists.
 *
 * @example
 * otherDesign('crisp') // 'vivid'
 */
export function otherDesign(design: Design): Design | undefined {
  return DESIGN_NAMES.find((name) => name !== design)
}

/** How people sign in: password, a one-time email link (passwordless), or not at all. */
export const AUTH_MODES = ['email', 'magic-link', 'none'] as const
/** One of {@link AUTH_MODES}. */
export type AuthMode = (typeof AUTH_MODES)[number]

/** Extra sign-in security (question 6). Public registration stays off unless picked (F-02). */
export const SIGN_IN_SECURITY = ['2fa', 'verification', 'passkeys', 'registration'] as const
/** One of {@link SIGN_IN_SECURITY}. */
export type SignInSecurity = (typeof SIGN_IN_SECURITY)[number]

/** Social login providers (question 7). */
export const SOCIAL_PROVIDERS = ['google', 'microsoft', 'github', 'apple'] as const
/** One of {@link SOCIAL_PROVIDERS}. */
export type SocialProvider = (typeof SOCIAL_PROVIDERS)[number]

/** API access for other apps (question 9). */
export const API_ACCESS = ['tokens', 'oauth', 'none'] as const
/** One of {@link API_ACCESS}. */
export type ApiAccess = (typeof API_ACCESS)[number]

/**
 * Starting roles (question 10), named after the roles they create (decision #27): admin + member,
 * or admin + manager + member + viewer.
 */
export const ROLE_SETS = ['admin-member', 'admin-manager-member-viewer'] as const
/** One of {@link ROLE_SETS}. */
export type RoleSet = (typeof ROLE_SETS)[number]

/** How a request picks its team (question 12). */
export const TENANT_RESOLVERS = ['switcher', 'subdomain'] as const
/** One of {@link TENANT_RESOLVERS}. */
export type TenantResolver = (typeof TENANT_RESOLVERS)[number]

/** Databases. MySQL comes first because it is the default (user decision, 2026-11-14). */
export const DATABASES = ['mysql', 'postgres', 'sqlite'] as const
/** One of {@link DATABASES}. */
export type Database = (typeof DATABASES)[number]

/** How the first admin gets a password (question 16). */
export const ADMIN_PASSWORD_MODES = ['generate', 'type'] as const
/** One of {@link ADMIN_PASSWORD_MODES}. */
export type AdminPasswordMode = (typeof ADMIN_PASSWORD_MODES)[number]

/** Cache, queue and sessions (question 18). */
export const CACHE_STORES = ['database', 'redis'] as const
/** One of {@link CACHE_STORES}. */
export type CacheStore = (typeof CACHE_STORES)[number]

/** File storage (question 19). */
export const STORAGE_DISKS = ['local', 's3'] as const
/** One of {@link STORAGE_DISKS}. */
export type StorageDisk = (typeof STORAGE_DISKS)[number]

/** Production mailer (question 20). Development always uses the Mailpit inbox or the log. */
export const MAILERS = ['later', 'smtp', 'resend', 'postmark', 'ses'] as const
/** One of {@link MAILERS}. */
export type Mailer = (typeof MAILERS)[number]

/** Test setups. */
export const TEST_SETUPS = ['vitest', 'vitest-playwright', 'none'] as const
/** One of {@link TEST_SETUPS}. */
export type TestSetup = (typeof TEST_SETUPS)[number]

/** Security profile (question 26). Strict: 2FA for admins, breached-password check, 8-hour sessions, strict CSP, HSTS preload. */
export const SECURITY_PROFILES = ['standard', 'strict'] as const
/** One of {@link SECURITY_PROFILES}. */
export type SecurityProfile = (typeof SECURITY_PROFILES)[number]

/** One AI model provider (question 28) and the `.env` key the developer fills in later. */
export interface AiProviderInfo {
  readonly value: string
  readonly label: string
  /** Written EMPTY into `.env` and `.env.example`; the installer never asks for a key (blueprint §2.1). */
  readonly envKey: string
  /** A non-secret example value, when the setting is not a secret (Ollama's local address). */
  readonly envExample?: string
}

/** One provider name from {@link AI_PROVIDERS}. */
export type AiProvider = 'anthropic' | 'openai' | 'google' | 'ollama'

/** AI providers, data-driven like {@link DESIGNS}: a new provider is one entry. First = default. */
export const AI_PROVIDERS: readonly (AiProviderInfo & { readonly value: AiProvider })[] =
  Object.freeze([
    { value: 'anthropic', label: 'Anthropic', envKey: 'ANTHROPIC_API_KEY' },
    { value: 'openai', label: 'OpenAI', envKey: 'OPENAI_API_KEY' },
    { value: 'google', label: 'Google', envKey: 'GOOGLE_API_KEY' },
    {
      value: 'ollama',
      label: 'Local models (Ollama)',
      envKey: 'OLLAMA_HOST',
      envExample: 'http://127.0.0.1:11434',
    },
  ])

/**
 * Everything known about one AI provider.
 *
 * @example
 * aiProviderInfo('openai').envKey // 'OPENAI_API_KEY'
 */
export function aiProviderInfo(provider: AiProvider): AiProviderInfo {
  const found = AI_PROVIDERS.find((entry) => entry.value === provider)
  if (found === undefined) throw new Error(`Unknown AI provider "${provider}"`)
  return found
}

/**
 * UI languages offered in the question (question 30). Any other language tag works with
 * `--ui-languages`; this list only keeps the picker short.
 */
export const UI_LANGUAGE_CHOICES = [
  { value: 'en', label: 'English' },
  { value: 'de', label: 'German' },
  { value: 'fr', label: 'French' },
  { value: 'es', label: 'Spanish' },
  { value: 'pt-BR', label: 'Portuguese (Brazil)' },
  { value: 'it', label: 'Italian' },
  { value: 'nl', label: 'Dutch' },
  { value: 'pl', label: 'Polish' },
  { value: 'tr', label: 'Turkish' },
  { value: 'ja', label: 'Japanese' },
  { value: 'zh-CN', label: 'Chinese (Simplified)' },
  { value: 'hi', label: 'Hindi' },
  { value: 'ar', label: 'Arabic' },
] as const

/** Default appearance (question 31). */
export const APPEARANCES = ['system', 'light', 'dark'] as const
/** One of {@link APPEARANCES}. */
export type Appearance = (typeof APPEARANCES)[number]

/** Monitoring (question 34): none, or OpenTelemetry export plus a health page. */
export const MONITORING = ['none', 'otel'] as const
/** One of {@link MONITORING}. */
export type Monitoring = (typeof MONITORING)[number]

/**
 * Deploy target (question 35). `node` and `docker` write a deploy recipe and the `/up` health
 * route; `docker` also writes a committed, secure production `Dockerfile` + `.dockerignore`
 * (opt-in only, ADR-0021). The local Sail-style compose file stays git-ignored (ADR-0006).
 */
export const DEPLOY_TARGETS = ['later', 'node', 'docker'] as const
/** One of {@link DEPLOY_TARGETS}. */
export type DeployTarget = (typeof DEPLOY_TARGETS)[number]

/** Follow-up answers of picked catalogue packages, keyed `<package id>.<question id>`. */
export type FeatureOptions = Readonly<Record<string, string>>

/**
 * Choices collected so far, from flags and questions. Anything missing gets its default later.
 *
 * Every field also accepts `undefined` explicitly, so complete {@link ProjectOptions} (where a
 * question that does not apply is `undefined`) can be read with the same helpers as raw answers.
 *
 * @example
 * const answers: Answers = { name: 'my-app', database: 'sqlite' }
 */
export interface Answers {
  readonly name?: string | undefined
  readonly mode?: SetupMode | undefined
  readonly stack?: Stack | undefined
  readonly design?: Design | undefined
  readonly ui?: UiStarter | undefined
  /** The auth kit (RFC-0030): a preset of the sign-in answers below, or no auth at all. */
  readonly authKit?: AuthKit | undefined
  readonly auth?: AuthMode | undefined
  readonly security?: readonly SignInSecurity[] | undefined
  readonly social?: readonly SocialProvider[] | undefined
  readonly sso?: boolean | undefined
  readonly apiAccess?: ApiAccess | undefined
  readonly roles?: RoleSet | undefined
  readonly teams?: boolean | undefined
  readonly tenantResolver?: TenantResolver | undefined
  readonly database?: Database | undefined
  readonly docker?: boolean | undefined
  /** Without Docker, MySQL/PostgreSQL connection details (the user runs the server). */
  readonly dbHost?: string | undefined
  readonly dbPort?: number | undefined
  readonly dbName?: string | undefined
  readonly dbUser?: string | undefined
  /** A Unix socket or Windows named pipe instead of host and port (MAMP, Homebrew, ...). */
  readonly dbSocket?: string | undefined
  /** TLS to your server: disable, prefer (default), require, verify-ca or verify-full. */
  readonly dbSslMode?: SslMode | undefined
  /** The CA certificate file for verify-ca / verify-full. */
  readonly dbSslCa?: string | undefined
  /**
   * The database password for a server the user runs. Kept out of {@link ProjectOptions} on
   * purpose: it goes straight into `.env` and never into setup.json, strutvane.json or the review.
   */
  readonly dbPassword?: string | undefined
  /**
   * A connection URL (`mysql://user:pass@host:3306/db`). A secret like the password: masked when
   * typed, `STRUT_DB_URL` in CI, written to `.env` only and never echoed.
   */
  readonly dbUrl?: string | undefined
  /**
   * Not a question: whether Docker is installed and running on this computer (probed once). Docker
   * mode is the default only when it is (blueprint §2.1 question 14; Docker is never required).
   */
  readonly dockerAvailable?: boolean | undefined
  readonly adminEmail?: string | undefined
  readonly adminPasswordMode?: AdminPasswordMode | undefined
  /**
   * A first-admin password the user typed (masked). Like `dbPassword` it never reaches
   * {@link ProjectOptions}: it goes to the seeder through the environment only (security F-18).
   */
  readonly adminPassword?: string | undefined
  readonly sampleData?: boolean | undefined
  readonly cache?: CacheStore | undefined
  readonly storage?: StorageDisk | undefined
  readonly mailer?: Mailer | undefined
  readonly locale?: string | undefined
  readonly timezone?: string | undefined
  readonly currency?: string | undefined
  /** Catalogue ids picked in question 22 ("extra features"). */
  readonly features?: readonly string[] | undefined
  readonly featureOptions?: FeatureOptions | undefined
  readonly testing?: TestSetup | undefined
  readonly agents?: boolean | undefined
  readonly git?: boolean | undefined
  readonly ci?: boolean | undefined
  readonly securityProfile?: SecurityProfile | undefined
  readonly activityLog?: boolean | undefined
  readonly ai?: boolean | undefined
  readonly aiProvider?: AiProvider | undefined
  readonly mcpServer?: boolean | undefined
  readonly uiLanguages?: readonly string[] | undefined
  readonly appearance?: Appearance | undefined
  readonly pwa?: boolean | undefined
  readonly liveUpdates?: boolean | undefined
  readonly monitoring?: Monitoring | undefined
  readonly deploy?: DeployTarget | undefined
  readonly editor?: boolean | undefined
  readonly devContainer?: boolean | undefined
  /**
   * Not a question: the `--preview-catalogue` developer flag. Offers packages that are not
   * published (or not compatible) yet, so unreleased packages can be tried (decisions #3, #109).
   */
  readonly previewCatalogue?: boolean | undefined
}

/** The keys of {@link Answers}, used to ask, change and summarise answers one at a time. */
export type AnswerKey = keyof Answers

/** Answers that are secrets: never stored, never shown, never in a generated committed file. */
export const SECRET_ANSWERS: readonly AnswerKey[] = Object.freeze([
  'dbPassword',
  'dbUrl',
  'adminPassword',
])

/** TLS modes for your own server, libpq's names (the MySQL driver maps them). */
export const SSL_MODES = ['disable', 'prefer', 'require', 'verify-ca', 'verify-full'] as const
/** One of {@link SSL_MODES}. */
export type SslMode = (typeof SSL_MODES)[number]

/**
 * How to reach a MySQL/PostgreSQL server the user runs (no Docker).
 *
 * @example
 * { host: '127.0.0.1', port: 3306, database: 'my_app', username: 'my_app' }
 */
export interface Connection {
  readonly host: string
  readonly port: number
  readonly database: string
  readonly username: string
  /** A socket or named pipe used instead of host:port, when given. */
  readonly socket?: string
  readonly sslMode: SslMode
  readonly sslCa?: string
}

/**
 * Complete, validated choices. Everything after the questions reads only this. A field is
 * `undefined` when its question does not apply (for example `design` in an API-only project).
 *
 * @example
 * options.database === 'mysql' && options.docker // start MySQL in Docker
 */
export interface ProjectOptions {
  readonly name: string
  /** Absolute path of the project folder. */
  readonly directory: string
  readonly mode: SetupMode
  readonly stack: Stack
  readonly design: Design | undefined
  readonly ui: UiStarter | undefined
  /** The auth kit (RFC-0030); `none` means no `@strutvane/auth`, so {@link auth} is `'none'`. */
  readonly authKit: AuthKit
  readonly auth: AuthMode
  /** Always empty without sign-in. */
  readonly security: readonly SignInSecurity[]
  /** Always empty without sign-in. */
  readonly social: readonly SocialProvider[]
  readonly sso: boolean
  /**
   * Always `'none'` without sign-in: API tokens live in `@strutvane/auth`. Such an app is still
   * deny-by-default: the framework refuses to start outside local development until sign-in is
   * installed or the API is made public on purpose (`publicApi`).
   */
  readonly apiAccess: ApiAccess
  readonly roles: RoleSet | undefined
  readonly teams: boolean
  readonly tenantResolver: TenantResolver | undefined
  readonly database: Database
  /**
   * Docker mode: EVERYTHING runs in containers (app on node:24, the database, Mailpit), like
   * Laravel Sail; `node strut` on the host forwards into the app container. Without Docker the
   * app runs on this computer.
   */
  readonly docker: boolean
  /** Only without Docker and with MySQL/PostgreSQL: the server the user runs. */
  readonly connection: Connection | undefined
  /** The first admin's address; `undefined` without sign-in. */
  readonly adminEmail: string | undefined
  /** `undefined` unless sign-in uses passwords. */
  readonly adminPasswordMode: AdminPasswordMode | undefined
  readonly sampleData: boolean
  readonly cache: CacheStore
  readonly storage: StorageDisk
  readonly mailer: Mailer
  readonly locale: string
  readonly timezone: string
  readonly currency: string
  /** Picked catalogue ids, in catalogue order. */
  readonly features: readonly string[]
  /** One answer for every follow-up question of every picked feature (defaults filled in). */
  readonly featureOptions: FeatureOptions
  readonly testing: TestSetup
  readonly agents: boolean
  readonly git: boolean
  readonly ci: boolean
  readonly securityProfile: SecurityProfile
  readonly activityLog: boolean
  readonly ai: boolean
  /** Only with `ai`. Its API key is never asked: `.env` gets an empty line to fill in later. */
  readonly aiProvider: AiProvider | undefined
  readonly mcpServer: boolean
  /** UI-only answers (`undefined` for an API-only project). */
  readonly uiLanguages: readonly string[] | undefined
  readonly appearance: Appearance | undefined
  readonly pwa: boolean | undefined
  readonly liveUpdates: boolean | undefined
  readonly monitoring: Monitoring
  readonly deploy: DeployTarget
  readonly editor: boolean
  /** A committed `.devcontainer/` for Codespaces (opt-in, ADR-0021). */
  readonly devContainer: boolean
  /** Unreleased packages were allowed (`--preview-catalogue`); kept so a resume offers the same. */
  readonly previewCatalogue: boolean
}

/** The shape of {@link DEFAULTS}: one default per question that has a fixed one. */
export interface Defaults {
  readonly mode: SetupMode
  readonly stack: Stack
  readonly design: Design
  readonly ui: UiStarter
  readonly authKit: AuthKit
  readonly auth: AuthMode
  readonly security: readonly SignInSecurity[]
  readonly social: readonly SocialProvider[]
  readonly sso: boolean
  readonly apiAccess: ApiAccess
  readonly roles: RoleSet
  readonly teams: boolean
  readonly tenantResolver: TenantResolver
  readonly database: Database
  readonly adminPasswordMode: AdminPasswordMode
  readonly cache: CacheStore
  readonly storage: StorageDisk
  readonly mailer: Mailer
  readonly locale: string
  readonly currency: string
  readonly features: readonly string[]
  readonly testing: TestSetup
  readonly agents: boolean
  readonly git: boolean
  readonly ci: boolean
  readonly securityProfile: SecurityProfile
  readonly ai: boolean
  readonly aiProvider: AiProvider
  readonly mcpServer: boolean
  readonly uiLanguages: readonly string[]
  readonly appearance: Appearance
  readonly pwa: boolean
  readonly liveUpdates: boolean
  readonly monitoring: Monitoring
  readonly deploy: DeployTarget
  readonly editor: boolean
  readonly devContainer: boolean
}

/**
 * The defaults used for anything not answered (blueprint §2.1, bold choices).
 *
 * Why MySQL + Docker: the user chose MySQL as the default database (2026-11-14), and Docker is
 * pre-selected for server databases. If Docker is missing, setup offers SQLite as the fallback.
 * With teams, PostgreSQL is pre-selected instead (see {@link defaultDatabase}).
 */
export const DEFAULTS: Defaults = Object.freeze({
  mode: 'recommended',
  stack: 'full',
  // The first design in DESIGNS (Crisp), so the default and the list can never disagree.
  design: 'crisp',
  ui: 'admin',
  // The Jetstream-like kit: exactly what new apps got before kits existed (RFC-0030 §1).
  authKit: 'full',
  auth: 'email',
  // Two-factor and email verification on; public registration OFF (security review F-02): only
  // invited accounts sign in until the developer opts in to public sign-up.
  security: Object.freeze(['2fa', 'verification'] as const),
  social: Object.freeze([] as const),
  sso: false,
  apiAccess: 'tokens',
  roles: 'admin-member',
  teams: false,
  tenantResolver: 'switcher',
  database: 'mysql',
  adminPasswordMode: 'generate',
  cache: 'database',
  storage: 'local',
  mailer: 'later',
  locale: 'en',
  currency: 'USD',
  // No extra package is pre-selected. RFC-0004 pre-selected the log viewer when it was
  // @strutvane/logs; ADR-0022 moved logging into the framework and left the viewer an add-on, and
  // since @strutvane/log-viewer 0.1.0 is published for framework 0.5 (catalogue of 2026-12-13) a
  // pre-selection would add it, and its peers (hono, express, react), to every new app. Whether it
  // should be the default again is the project lead's call; until then a new app gets what 0.4 gave.
  features: Object.freeze([] as const),
  testing: 'vitest',
  agents: true,
  git: true,
  ci: true,
  securityProfile: 'standard',
  ai: false,
  aiProvider: 'anthropic',
  mcpServer: false,
  uiLanguages: Object.freeze(['en'] as const),
  appearance: 'system',
  pwa: false,
  liveUpdates: false,
  monitoring: 'none',
  deploy: 'later',
  editor: true,
  devContainer: false,
} as const)

/** Every problem found in one set of answers. `problems` are full sentences for the user. */
export class OptionsError extends Error {
  readonly problems: readonly string[]

  /** @param problems - one plain-language sentence per problem */
  constructor(problems: readonly string[]) {
    super(`These choices do not work together:\n${problems.map((p) => `  - ${p}`).join('\n')}`)
    this.name = 'OptionsError'
    this.problems = problems
  }
}

// ── Effective values and "does this apply?" rules, shared by resolveOptions and the registry ──

/**
 * The auth kit: the answer, else `none` for a project stored before kits with "no sign-in"
 * (`auth: 'none'` in its strutvane.json), else the default.
 */
export const authKitOf = (a: Answers): AuthKit =>
  a.authKit ?? (a.auth === 'none' ? 'none' : DEFAULTS.authKit)
/** Everything the chosen kit decides (`auth-kits.ts`). */
export const kitOf = (a: Answers): AuthKitSpec => authKitSpec(authKitOf(a))
/** The stack: the answer, else the default (API-only for a kit without admin screens). */
export const stackOf = (a: Answers): Stack => a.stack ?? (kitOf(a).screens ? DEFAULTS.stack : 'api')
/** Sign-in mode: the answer, else the default (`none` for a kit without sign-in). */
export const authOf = (a: Answers): AuthMode =>
  a.auth ?? (kitOf(a).authKit !== undefined ? DEFAULTS.auth : 'none')
/** Is there a React UI (and so a design and a UI starter)? */
export const hasUi = (a: Answers): boolean => stackOf(a) === 'full'
/** Do people sign in at all? */
export const hasSignIn = (a: Answers): boolean => authOf(a) !== 'none'
/** Do people sign in with a password (so the first admin needs one)? */
export const hasPasswords = (a: Answers): boolean => authOf(a) === 'email'
/** Is the sign-in method asked (the kit has sign-in and lets you pick password or email link)? */
export const methodAsked = (a: Answers): boolean =>
  kitOf(a).authKit !== undefined && kitOf(a).methodAsked
/** May social login be added (the kit has sign-in and allows it)? */
export const socialApplies = (a: Answers): boolean => hasSignIn(a) && kitOf(a).social
/**
 * Does the teams question apply? With sign-in, in Custom mode always; in Recommended mode only
 * for kits that ask it (headless, full), or when it was answered already (a flag).
 */
export const teamsApplies = (a: Answers): boolean =>
  hasSignIn(a) && (kitOf(a).teamsAsked || a.mode === 'custom' || a.teams !== undefined)
/** Teams are on (they need sign-in). */
export const teamsOf = (a: Answers): boolean => hasSignIn(a) && (a.teams ?? DEFAULTS.teams)
/** The database: the answer, or the default for the teams answer. */
export const databaseOf = (a: Answers): Database => a.database ?? defaultDatabase(teamsOf(a))
/** Docker mode: the answer, or the default for the database. */
export const dockerOf = (a: Answers): boolean =>
  a.docker ?? (dockerByDefault(databaseOf(a)) && a.dockerAvailable !== false)
/** Connection questions apply only without Docker and with a server database. */
export const needsConnection = (a: Answers): boolean => !dockerOf(a) && databaseOf(a) !== 'sqlite'
/** AI features inside the app: the answer, or the default. */
export const aiOf = (a: Answers): boolean => a.ai ?? DEFAULTS.ai
/**
 * Activity history is on by default for teams apps: with several customer companies in one
 * database, "who changed what" is the first thing support and auditors ask for.
 */
export const defaultActivityLog = (a: Answers): boolean => teamsOf(a)
/** Git: the answer, or the default. */
export const gitOf = (a: Answers): boolean => a.git ?? DEFAULTS.git

/**
 * The database pre-selected for new projects: MySQL, or PostgreSQL when teams are on (PostgreSQL
 * adds row-level security). MySQL stays allowed with teams; the installer then shows a note.
 *
 * @example
 * defaultDatabase(false) // 'mysql'
 * defaultDatabase(true)  // 'postgres'
 */
export function defaultDatabase(teams: boolean): Database {
  return teams ? 'postgres' : DEFAULTS.database
}

/**
 * Is Docker mode the default for this database? Yes for MySQL and PostgreSQL (user decision:
 * pre-selected); no for SQLite, which needs no server (Docker mode is still allowed).
 *
 * @example
 * dockerByDefault('mysql')  // true
 * dockerByDefault('sqlite') // false
 */
export function dockerByDefault(database: Database): boolean {
  return database !== 'sqlite'
}

/**
 * Sample data is on by default for the admin starter only: there it fills the generated screens;
 * a blank UI or an API has nothing to show it in.
 *
 * @example
 * defaultSampleData({}) // true (full stack, admin starter)
 */
export function defaultSampleData(a: Answers): boolean {
  return hasUi(a) && (a.ui ?? DEFAULTS.ui) === 'admin'
}

/**
 * The first admin's address: `admin@<name>.test` (`.test` is reserved, so no mail can ever leave).
 *
 * @example
 * defaultAdminEmail('acme') // 'admin@acme.test'
 */
export function defaultAdminEmail(name: string | undefined): string {
  return `admin@${name !== undefined && name.trim() !== '' ? name.trim() : 'app'}.test`
}

/**
 * The time zone of this computer (question 21's default), or UTC when it cannot be read.
 *
 * @example
 * defaultTimeZone() // 'Asia/Kolkata'
 */
export function defaultTimeZone(): string {
  const detected = Intl.DateTimeFormat().resolvedOptions().timeZone
  return isTimeZone(detected) ? detected : 'UTC'
}

/** Does this runtime know the time zone? (Intl throws a RangeError for unknown zones.) */
export function isTimeZone(value: string): boolean {
  if (!/^[A-Za-z][A-Za-z0-9_+\-/]{0,63}$/.test(value)) return false
  try {
    new Intl.DateTimeFormat('en', { timeZone: value })
    return true
  } catch {
    return false
  }
}

/** A language tag such as `en`, `de` or `pt-BR`. */
export const isLocale = (value: string): boolean => /^[a-z]{2,3}(-[A-Z]{2})?$/.test(value)
/** An ISO 4217 currency code such as `USD` or `EUR`. */
export const isCurrency = (value: string): boolean => /^[A-Z]{3}$/.test(value)
/**
 * A plain email address (one @, no spaces or quotes; strict on purpose, it lands in .env and in
 * printed commands). No leading `-`: in a command it would read as an option.
 */
export const isEmail = (value: string): boolean =>
  value.length <= 254 &&
  !value.startsWith('-') &&
  /^[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]{1,63}(\.[A-Za-z0-9-]{1,63})+$/.test(value)

/** The shortest password a user may type for the first admin. */
export const MIN_ADMIN_PASSWORD = 12

/**
 * Is this database enforcing tenant isolation itself (row-level security)? Only PostgreSQL.
 * With MySQL or SQLite, isolation comes from the ORM tenant scope alone, and we say so.
 *
 * @example
 * hasRowLevelSecurity('postgres') // true
 */
export function hasRowLevelSecurity(database: Database): boolean {
  return database === 'postgres'
}

/**
 * The note shown when teams are chosen on a database without row-level security.
 * Returns `undefined` when no note is needed.
 *
 * @example
 * teamsNote(true, 'mysql') // 'Teams on MySQL: each team\'s data is isolated by ...'
 */
export function teamsNote(teams: boolean, database: Database): string | undefined {
  if (!teams || hasRowLevelSecurity(database)) return undefined
  const label = DATABASE_LABELS[database]
  return `Teams on ${label}: each team's data is isolated by the ORM tenant scope. PostgreSQL adds row-level security as a second lock.`
}

/** Human names for databases, used in questions, notes and the review box. */
export const DATABASE_LABELS: Readonly<Record<Database, string>> = Object.freeze({
  mysql: 'MySQL',
  postgres: 'PostgreSQL',
  sqlite: 'SQLite',
})

/**
 * Fill in defaults, check the rules, and return complete options.
 * Throws {@link OptionsError} listing every problem at once.
 *
 * @param answers - what flags and questions produced
 * @param cwd - the folder the user ran the command in (the project goes in `<cwd>/<name>`)
 * @param catalogue - the package index used to check feature picks (the installer's by default)
 *
 * @example
 * resolveOptions({ name: 'my-app' }, 'C:/code').database // 'mysql'
 */
export function resolveOptions(
  answers: Answers,
  cwd: string,
  catalogue: Catalogue = installerCatalogue(),
): ProjectOptions {
  const problems: string[] = []
  const name = answers.name?.trim() ?? ''
  problems.push(...validateProjectName(name))

  const authKit = authKitOf(answers)
  problems.push(...kitProblems(answers))
  const stack = stackOf(answers)
  const ui = onlyIf(
    hasUi(answers),
    answers.ui,
    DEFAULTS.ui,
    'an API-only project has no UI: drop --ui, or use --stack full',
    problems,
  )
  const design = onlyIf(
    hasUi(answers),
    answers.design,
    DEFAULTS.design,
    'an API-only project has no UI to style: drop --design, or use --stack full',
    problems,
  )
  const auth = authOf(answers)
  const signIn = hasSignIn(answers)
  const security = signInList(
    signIn,
    answers.security,
    kitSecurity(authKit),
    '--security',
    problems,
  )
  // A kit with sign-in but without social login refuses --social itself (kitProblems).
  const social = signInList(
    socialApplies(answers),
    answers.social,
    DEFAULTS.social,
    signIn ? undefined : '--social',
    problems,
  )
  if (!signIn && answers.teams === true) {
    problems.push(`teams need sign-in (a team is a group of users): drop --teams, ${WITH_SIGN_IN}`)
  }
  const teams = teamsOf(answers)
  const sso = resolveSso(teams, answers.sso, problems)
  const apiAccess = resolveApiAccess(answers, problems)
  const roles = onlyIf(
    signIn,
    answers.roles,
    DEFAULTS.roles,
    `starting roles need sign-in: drop --roles, ${WITH_SIGN_IN}`,
    problems,
  )
  const tenantResolver = onlyIf(
    teams,
    answers.tenantResolver,
    DEFAULTS.tenantResolver,
    'how a request picks its team needs teams: drop --tenant, or add --teams',
    problems,
  )
  const database = databaseOf(answers)
  const docker = dockerOf(answers)
  const connection = resolveConnection(name, database, docker, answers, problems)
  const adminEmail = resolveAdminEmail(signIn, name, answers.adminEmail, problems)
  const adminPasswordMode = onlyIf(
    hasPasswords(answers),
    answers.adminPasswordMode,
    DEFAULTS.adminPasswordMode,
    'the admin password is only for email + password sign-in: drop --admin-password',
    problems,
  )
  checkTypedAdminPassword(adminPasswordMode, answers.adminPassword, problems)
  // The typed database password goes into .env: refuse what .env cannot hold before anything is
  // written, without ever repeating the password.
  const dbPasswordProblem =
    answers.dbPassword === undefined ? undefined : envValueProblem(answers.dbPassword)
  if (dbPasswordProblem !== undefined)
    problems.push(
      `the database password ${dbPasswordProblem}, which .env cannot store: choose another password`,
    )
  const locale = checked(
    answers.locale ?? DEFAULTS.locale,
    isLocale,
    (v) => `--locale "${v}" is not a language tag (for example en, de or pt-BR)`,
    problems,
  )
  const timezone = checked(
    answers.timezone ?? defaultTimeZone(),
    isTimeZone,
    (v) =>
      `--timezone "${v}" is not a time zone this computer knows (for example Europe/Berlin or UTC)`,
    problems,
  )
  const currency = checked(
    answers.currency ?? DEFAULTS.currency,
    isCurrency,
    (v) => `--currency "${v}" is not a 3-letter currency code (for example USD or EUR)`,
    problems,
  )
  const { features, featureOptions } = resolveFeatures(
    answers.features,
    answers.featureOptions,
    catalogue,
    answers.previewCatalogue === true,
    problems,
  )
  const git = gitOf(answers)
  if (!git && answers.ci === true)
    problems.push('a CI workflow needs git: drop --ci-workflow, or use --git')
  const ai = aiOf(answers)
  const aiProvider = onlyIf(
    ai,
    answers.aiProvider,
    DEFAULTS.aiProvider,
    'an AI provider needs AI features: drop --ai-provider, or add --ai',
    problems,
  )
  const withUi = hasUi(answers)
  const uiProblem = (flag: string) =>
    `an API-only project has no UI: drop ${flag}, or use --stack full`
  const uiLanguages = onlyIf(
    withUi,
    answers.uiLanguages,
    DEFAULTS.uiLanguages,
    uiProblem('--ui-languages'),
    problems,
  )
  if (uiLanguages !== undefined) {
    if (uiLanguages.length === 0)
      problems.push('pick at least one UI language (for example --ui-languages en)')
    for (const tag of uiLanguages)
      if (!isLocale(tag))
        problems.push(`--ui-languages "${tag}" is not a language tag (for example en, de or pt-BR)`)
  }
  const appearance = onlyIf(
    withUi,
    answers.appearance,
    DEFAULTS.appearance,
    uiProblem('--appearance'),
    problems,
  )
  const pwa = onlyIf(withUi, answers.pwa, DEFAULTS.pwa, uiProblem('--pwa'), problems)
  const liveUpdates = onlyIf(
    withUi,
    answers.liveUpdates,
    DEFAULTS.liveUpdates,
    uiProblem('--live-updates'),
    problems,
  )

  if (problems.length > 0) throw new OptionsError(problems)
  return Object.freeze({
    name,
    // The name has no slashes (validated above), so this is always `<cwd>/<name>`.
    directory: resolve(cwd, name),
    mode: answers.mode ?? DEFAULTS.mode,
    stack,
    design,
    ui,
    authKit,
    auth,
    security,
    social,
    sso,
    apiAccess,
    roles,
    teams,
    tenantResolver,
    database,
    docker,
    connection,
    adminEmail,
    adminPasswordMode,
    sampleData: answers.sampleData ?? defaultSampleData(answers),
    cache: answers.cache ?? DEFAULTS.cache,
    storage: answers.storage ?? DEFAULTS.storage,
    mailer: answers.mailer ?? DEFAULTS.mailer,
    locale,
    timezone,
    currency,
    features,
    featureOptions,
    testing: answers.testing ?? DEFAULTS.testing,
    agents: answers.agents ?? DEFAULTS.agents,
    git,
    ci: git && (answers.ci ?? DEFAULTS.ci),
    securityProfile: answers.securityProfile ?? DEFAULTS.securityProfile,
    activityLog: answers.activityLog ?? defaultActivityLog(answers),
    ai,
    aiProvider,
    mcpServer: answers.mcpServer ?? DEFAULTS.mcpServer,
    uiLanguages: uiLanguages === undefined ? undefined : Object.freeze([...new Set(uiLanguages)]),
    appearance,
    pwa,
    liveUpdates,
    monitoring: answers.monitoring ?? DEFAULTS.monitoring,
    deploy: answers.deploy ?? DEFAULTS.deploy,
    editor: answers.editor ?? DEFAULTS.editor,
    devContainer: answers.devContainer ?? DEFAULTS.devContainer,
    previewCatalogue: answers.previewCatalogue === true,
  })
}

/**
 * A value that exists only when a condition holds (a UI starter only with a UI, ...). Given
 * explicitly where it cannot apply, it is refused instead of silently ignored.
 */
function onlyIf<T>(
  applies: boolean,
  given: T | undefined,
  fallback: T,
  problem: string,
  problems: string[],
): T | undefined {
  if (applies) return given ?? fallback
  if (given !== undefined) problems.push(problem)
  return undefined
}

/** How every "needs sign-in" problem ends: the kits that have it. */
const WITH_SIGN_IN = 'or use an --auth-kit with sign-in (api, headless, basic or full)'

/**
 * What the auth kit refuses (RFC-0030 §1, §4): admin screens on a kit made for your own frontend
 * or without sign-in, a sign-in method on the `none` kit, an email link on the `api` kit (a SPA
 * signs in with a password, Sanctum-style), and "no sign-in" under a kit that has it.
 *
 * Why refused instead of quietly adjusted: a flag that silently does nothing is how a user ends
 * up with a different app than the one they asked for (acceptance B-21).
 *
 * @example
 * kitProblems({ authKit: 'api', stack: 'full' })
 * // ['the api auth kit has no admin screens (it is for your own frontend): drop --stack full, or use --auth-kit basic or full']
 */
export function kitProblems(answers: Answers): string[] {
  const kit = kitOf(answers)
  const signIn = kit.authKit !== undefined
  const problems: string[] = []
  if (!kit.screens && answers.stack === 'full') {
    const why = signIn
      ? 'it is for your own frontend'
      : 'admin screens without sign-in are never served outside development'
    problems.push(
      `the ${kit.value} auth kit has no admin screens (${why}): drop --stack full, or use --auth-kit ${kitsWithScreens()}`,
    )
  }
  if (!signIn && answers.auth !== undefined && answers.auth !== 'none')
    problems.push(
      `the none auth kit has no sign-in: drop --sign-in, ${WITH_SIGN_IN.replace('or use', 'or pick')}`,
    )
  if (signIn && answers.auth === 'none')
    problems.push(
      `the ${kit.value} auth kit has sign-in: drop --sign-in none, or use --auth-kit none for no sign-in at all`,
    )
  if (signIn && !kit.methodAsked && answers.auth === 'magic-link')
    problems.push(
      `the ${kit.value} auth kit signs in with a password only (a SPA signs in like Sanctum): drop --sign-in, or use --auth-kit headless, basic or full`,
    )
  if (signIn && !kit.social && (answers.social ?? []).length > 0)
    problems.push(
      `the ${kit.value} auth kit has no social login: drop --social, or use --auth-kit headless, basic or full`,
    )
  return problems
}

/**
 * A list that needs sign-in. Sorted in list order so the output never depends on typing order.
 * `flag` names the flag in the "needs sign-in" problem; `undefined` when another rule already
 * explains why the list does not apply.
 */
function signInList<T extends string>(
  applies: boolean,
  given: readonly T[] | undefined,
  fallback: readonly T[],
  flag: string | undefined,
  problems: string[],
): readonly T[] {
  if (!applies) {
    if (flag !== undefined && given !== undefined && given.length > 0)
      problems.push(`${flag} needs sign-in: drop ${flag}, ${WITH_SIGN_IN}`)
    return Object.freeze([])
  }
  return Object.freeze([...new Set(given ?? fallback)])
}

/** Enterprise SSO is per customer company, so it needs teams. */
function resolveSso(teams: boolean, sso: boolean | undefined, problems: string[]): boolean {
  if (sso === true && !teams)
    problems.push(
      'enterprise SSO is set up per customer company, so it needs teams: drop --sso, or add --teams',
    )
  return teams && (sso ?? DEFAULTS.sso)
}

/**
 * API access: the answer, or the kit's default. Without sign-in there is none: API tokens and an
 * OAuth server both need `@strutvane/auth`'s accounts. The API still refuses strangers (deny by
 * default): outside local development the framework does not start without sign-in unless the
 * API is made public on purpose.
 *
 * A project stored before kits with "no sign-in" recorded `apiAccess: 'tokens'` (the old rule);
 * it never had a token store, so that stored value is read as `none` instead of breaking its
 * `npm run setup`. A new answer (any project with an explicit kit) is refused instead.
 */
function resolveApiAccess(answers: Answers, problems: string[]): ApiAccess {
  const given = answers.apiAccess
  if (hasSignIn(answers)) return given ?? kitApiAccess(authKitOf(answers))
  const storedBeforeKits = answers.authKit === undefined && given === 'tokens'
  if (given !== undefined && given !== 'none' && !storedBeforeKits)
    problems.push(
      `API access needs sign-in (tokens are accounts' keys): drop --api, ${WITH_SIGN_IN}`,
    )
  return 'none'
}

/** The first admin's email: only with sign-in; checked strictly because it lands in `.env`. */
function resolveAdminEmail(
  signIn: boolean,
  name: string,
  given: string | undefined,
  problems: string[],
): string | undefined {
  if (!signIn) {
    if (given !== undefined)
      problems.push(
        `there is no admin account without sign-in: drop --admin-email, ${WITH_SIGN_IN}`,
      )
    return undefined
  }
  const email = given?.trim() ?? defaultAdminEmail(name)
  // An address derived from a bad name is not a second problem: the name's own message covers
  // it, and fixing the name fixes the address (acceptance B-21).
  const derivedFromBadName = given === undefined && validateProjectName(name).length > 0
  if (!isEmail(email) && !derivedFromBadName)
    problems.push(`"${email}" is not a valid email address for the first admin`)
  return email
}

/** A typed admin password must be long enough, and only exists in "type it" mode. */
function checkTypedAdminPassword(
  mode: AdminPasswordMode | undefined,
  password: string | undefined,
  problems: string[],
): void {
  if (password === undefined) return
  if (mode !== 'type') {
    problems.push(
      'an admin password was given, but the admin password is generated: use --admin-password type',
    )
  } else if (password.length < MIN_ADMIN_PASSWORD) {
    problems.push(`the first admin's password needs at least ${MIN_ADMIN_PASSWORD} characters`)
  }
}

/** Keep a value when it passes `test`, otherwise record why. */
function checked(
  value: string,
  test: (value: string) => boolean,
  problem: (value: string) => string,
  problems: string[],
): string {
  if (!test(value)) problems.push(problem(value))
  return value
}

/**
 * Extra features: every id must be offered by the catalogue (published and compatible, or any
 * listed package with `--preview-catalogue`), and every follow-up answer must belong to a picked
 * feature and fit its question. Follow-ups left unanswered take the package's declared default.
 */
function resolveFeatures(
  given: readonly string[] | undefined,
  givenOptions: FeatureOptions | undefined,
  catalogue: Catalogue,
  preview: boolean,
  problems: string[],
): { features: readonly string[]; featureOptions: FeatureOptions } {
  const offered = offeredEntries(catalogue, { preview })
  const picked = new Set(given ?? DEFAULTS.features)
  for (const id of picked) {
    // A default the catalogue does not offer (yet) is quietly dropped; only a typed pick is an error.
    if (given !== undefined && !offered.some((entry) => entry.id === id)) {
      problems.push(featureProblem(id, catalogue))
    }
  }
  // Catalogue order, so the result never depends on the order the ids were typed.
  const ordered = offered.filter((entry) => picked.has(entry.id))
  const featureOptions: Record<string, string> = {}
  for (const entry of ordered) {
    const resolved = resolveFollowUps(entry, givenOptions ?? {})
    problems.push(...resolved.problems)
    Object.assign(featureOptions, resolved.values)
  }
  for (const key of Object.keys(givenOptions ?? {})) {
    if (!(key in featureOptions))
      problems.push(`--feature-option ${key} belongs to no picked feature with that question`)
  }
  return {
    features: Object.freeze(ordered.map((entry) => entry.id)),
    featureOptions: Object.freeze(featureOptions),
  }
}

/** Why a typed feature id cannot be picked, in the words of decision #109. */
function featureProblem(id: string, catalogue: Catalogue): string {
  const entry: CatalogueEntry | undefined = catalogue.entries.find(
    (candidate) => candidate.id === id,
  )
  if (
    entry === undefined ||
    entry.kind !== 'package' ||
    entry.deprecated ||
    entry.status === 'shelved'
  ) {
    // Name what can be picked (acceptance D-16: "Search with: node strut add" pointed at a
    // command that only says a package argument is missing).
    const offered = offeredEntries(catalogue).map((candidate) => candidate.id)
    const list = offered.length === 0 ? 'none in this release' : offered.join(', ')
    return `--features "${id}" is not a package in the catalogue. You can pick: ${list}.`
  }
  if (!entry.published) {
    return `--features "${id}": ${entry.package} isn't available yet (planned for ${plannedRelease(entry.phase)}). Try unreleased packages with --preview-catalogue.`
  }
  return `--features "${id}": ${entry.package} has no version for this framework version yet.`
}

/** The default port of each server database. */
export const DEFAULT_DATABASE_PORTS: Readonly<{ mysql: 3306; postgres: 5432 }> = Object.freeze({
  mysql: 3306,
  postgres: 5432,
} as const)

/** Host names and IPs: letters, digits, dots, dashes, colons (IPv6) and brackets. */
const HOST = /^[A-Za-z0-9.:[\]-]{1,253}$/
/** Database and user names as servers accept them unquoted. */
const IDENTIFIER = /^[A-Za-z0-9_$-]{1,64}$/

/**
 * Connection details exist only without Docker and for a server database. Defaults: this
 * computer, the standard port, and names derived from the project name.
 */
function resolveConnection(
  name: string,
  database: Database,
  docker: boolean,
  answers: Answers,
  problems: string[],
): Connection | undefined {
  const given = [
    answers.dbHost,
    answers.dbPort,
    answers.dbName,
    answers.dbUser,
    answers.dbSocket,
    answers.dbSslMode,
    answers.dbSslCa,
    answers.dbUrl,
  ].some((v) => v !== undefined)
  if (docker || database === 'sqlite') {
    if (given)
      problems.push(
        'connection details (--db-host, --db-port, --db-name, --db-user, --db-socket, --db-sslmode, --db-ssl-ca, STRUT_DB_URL) are only for MySQL/PostgreSQL without Docker',
      )
    return undefined
  }
  const id = sqlIdentifier(name.length > 0 ? name : 'app')
  const sslMode = answers.dbSslMode ?? 'prefer'
  const socket =
    answers.dbSocket === undefined || answers.dbSocket === '' ? undefined : answers.dbSocket
  const sslCa =
    answers.dbSslCa === undefined || answers.dbSslCa === '' ? undefined : answers.dbSslCa
  const connection: Connection = {
    host: answers.dbHost ?? '127.0.0.1',
    port: answers.dbPort ?? DEFAULT_DATABASE_PORTS[database],
    database: answers.dbName ?? id,
    username: answers.dbUser ?? defaultDatabaseUser(database),
    sslMode,
    ...(socket === undefined ? {} : { socket }),
    ...(sslCa === undefined ? {} : { sslCa }),
  }
  if (!HOST.test(connection.host))
    problems.push(
      `"${connection.host}" is not a valid database host (use a name like db.example.com or an IP address)`,
    )
  if (!Number.isInteger(connection.port) || connection.port < 1 || connection.port > 65535)
    problems.push(`database port ${connection.port} must be a number from 1 to 65535`)
  if (!IDENTIFIER.test(connection.database))
    problems.push(
      `"${connection.database}" is not a valid database name (letters, digits, _, - and $)`,
    )
  if (!IDENTIFIER.test(connection.username))
    problems.push(
      `"${connection.username}" is not a valid database user (letters, digits, _, - and $)`,
    )
  if (!SSL_MODES.includes(sslMode))
    problems.push(`--db-sslmode "${String(sslMode)}" is not one of: ${SSL_MODES.join(', ')}`)
  if (socket !== undefined && !PATH_VALUE.test(socket))
    problems.push('--db-socket must be a plain file path (no quotes or line breaks)')
  if (sslCa !== undefined && !PATH_VALUE.test(sslCa))
    problems.push('--db-ssl-ca must be a plain file path (no quotes or line breaks)')
  if (sslCa !== undefined && !sslMode.startsWith('verify'))
    problems.push('--db-ssl-ca is only used with --db-sslmode verify-ca or verify-full')
  return Object.freeze(connection)
}

/** A file path that is safe in `.env` unquoted-or-quoted and in a config file. */
const PATH_VALUE = /^[^\0\r\n'"`]{1,1024}$/

/**
 * The usual administrator account of a fresh local server: `root` for MySQL/MariaDB (XAMPP, WAMP,
 * MAMP, Laragon), `postgres` for PostgreSQL (Postgres.app, the installers).
 *
 * @example
 * defaultDatabaseUser('postgres') // 'postgres'
 */
export function defaultDatabaseUser(database: Database): string {
  return database === 'postgres' ? 'postgres' : 'root'
}

/**
 * Is this host this computer? An empty password is fine there (XAMPP's root has none), with a
 * warning; a server elsewhere always needs one.
 *
 * @example
 * isLocalHost('127.0.0.1') // true
 */
export function isLocalHost(host: string): boolean {
  return ['localhost', '127.0.0.1', '::1', '[::1]'].includes(host.toLowerCase())
}

/** What a database URL says, with the password kept apart (never printed). */
export interface ParsedDatabaseUrl {
  readonly database: 'mysql' | 'postgres'
  readonly host: string
  readonly port: number
  readonly name: string
  readonly user: string
  readonly password: string
  readonly sslMode: SslMode | undefined
}

/**
 * Parse and check a `DB_URL` (`mysql://`, `mariadb://`, `postgres://`, `postgresql://`). Returns
 * the parts, or a problem in words that never contains the URL or its password.
 *
 * @example
 * parseDatabaseUrl('mysql://root:pw@127.0.0.1:3306/shop') // { database: 'mysql', host: '127.0.0.1', ... }
 */
export function parseDatabaseUrl(text: string): ParsedDatabaseUrl | string {
  let url: URL
  try {
    url = new URL(text.trim())
  } catch {
    return 'the database URL is not a valid URL (for example mysql://user:password@127.0.0.1:3306/my_app)'
  }
  const scheme = url.protocol.replace(/:$/, '').toLowerCase()
  const database =
    scheme === 'mysql' || scheme === 'mariadb'
      ? 'mysql'
      : scheme === 'postgres' || scheme === 'postgresql'
        ? 'postgres'
        : undefined
  if (database === undefined)
    return 'the database URL must start with mysql://, mariadb://, postgres:// or postgresql://'
  const host = url.hostname
  const name = decodeURIComponent(url.pathname.replace(/^\//, ''))
  const user = decodeURIComponent(url.username)
  const port = url.port === '' ? DEFAULT_DATABASE_PORTS[database] : Number(url.port)
  if (!HOST.test(host)) return 'the database URL has no valid host'
  if (!IDENTIFIER.test(name))
    return 'the database URL needs a database name after the host (letters, digits, _, - and $)'
  if (!IDENTIFIER.test(user))
    return 'the database URL needs a user name (letters, digits, _, - and $)'
  const rawMode = url.searchParams.get('sslmode') ?? url.searchParams.get('ssl-mode') ?? undefined
  const sslMode =
    rawMode === undefined ? undefined : SSL_MODES.find((mode) => mode === rawMode.toLowerCase())
  if (rawMode !== undefined && sslMode === undefined)
    return `the database URL's sslmode must be one of: ${SSL_MODES.join(', ')}`
  let password: string
  try {
    password = decodeURIComponent(url.password)
  } catch {
    return 'the database URL has a badly encoded password'
  }
  return { database, host, port, name, user, password, sslMode }
}

/**
 * Complete options read back as answers (connection flattened), so the registry can describe them,
 * rebuild the equivalent command, or re-check them on resume.
 *
 * @example
 * answersOf(options).dbHost // '127.0.0.1' (from options.connection)
 */
export function answersOf(options: Omit<ProjectOptions, 'directory'>): Answers {
  const { connection, ...rest } = options
  if (connection === undefined) return rest
  return {
    ...rest,
    dbHost: connection.host,
    dbPort: connection.port,
    dbName: connection.database,
    dbUser: connection.username,
    dbSslMode: connection.sslMode,
    ...(connection.socket === undefined ? {} : { dbSocket: connection.socket }),
    ...(connection.sslCa === undefined ? {} : { dbSslCa: connection.sslCa }),
  }
}
