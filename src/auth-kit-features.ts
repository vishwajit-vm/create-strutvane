/**
 * The adapter to `@strutvane/auth/kits` (auth PR #45, RFC-0030 §1.1): which feature switches each
 * auth kit sets, in exactly the shape auth documents (`KIT_FEATURE_KEYS`, `kitFeatures(kit,
 * { registration, teams, method })`, the `// Auth kit: …` marker that `node strut auth:kit`
 * reads), so `config/auth.ts` from the installer and from `node strut install:auth --kit` agree.
 *
 * Why a copy of auth's table instead of an import: the installer has no runtime dependency
 * besides `@clack/prompts` (decision B8: it runs before any app exists and must stay small), and
 * `@strutvane/auth/kits` is not published yet (it comes with auth 0.5.7). Everything else in the
 * installer reads kits through this one module, so the swap is local: once auth 0.5.7+ is on npm,
 * a test compares this table with the published `@strutvane/auth/kits` (or the installer imports
 * it, if decision B8 is changed for it).
 *
 * @module
 */

/** The kits auth knows (`none` is not one: it means auth is not installed). */
export type AuthPackageKit = 'api' | 'headless' | 'basic' | 'full'

/**
 * Every switch of `config/auth.ts` `features`, in auth's order. `passwordReset` is not one (it
 * follows `password`, decision #25); `screens` only tells `@strutvane/ui` whether to show
 * sign-in screens.
 */
export const KIT_FEATURE_KEYS = [
  'password',
  'registration',
  'emailVerification',
  'passwordConfirmation',
  'twoFactor',
  'passkeys',
  'emailLink',
  'apiTokens',
  'teams',
  'impersonation',
  'browserSessions',
  'screens',
] as const
/** One of {@link KIT_FEATURE_KEYS}. */
export type KitFeature = (typeof KIT_FEATURE_KEYS)[number]
/** Every switch as a boolean. */
export type KitFeatures = Readonly<Record<KitFeature, boolean>>

/**
 * How a kit sets a switch: fixed `on`/`off`, `asked` (sign-up, teams; default off, review F-02)
 * or `method` (password / email link, from the sign-in method question).
 */
type KitSwitch = 'on' | 'off' | 'asked' | 'method'

/** A kit's switches; anything not listed is off. */
const KIT_SWITCHES: Readonly<Record<AuthPackageKit, Partial<Record<KitFeature, KitSwitch>>>> =
  Object.freeze({
    api: { password: 'on', passwordConfirmation: 'on', apiTokens: 'on' },
    headless: {
      password: 'method',
      emailLink: 'method',
      registration: 'asked',
      emailVerification: 'on',
      passwordConfirmation: 'on',
      twoFactor: 'on',
      passkeys: 'on',
      apiTokens: 'on',
      browserSessions: 'on',
      teams: 'asked',
    },
    basic: {
      password: 'method',
      emailLink: 'method',
      registration: 'asked',
      emailVerification: 'on',
      passwordConfirmation: 'on',
      screens: 'on',
    },
    full: {
      password: 'method',
      emailLink: 'method',
      registration: 'asked',
      emailVerification: 'on',
      passwordConfirmation: 'on',
      twoFactor: 'on',
      passkeys: 'on',
      apiTokens: 'on',
      browserSessions: 'on',
      teams: 'asked',
      screens: 'on',
    },
  })

/** The answers for a kit's `asked` and `method` switches (auth's `KitAnswers`). */
export interface KitAnswers {
  readonly registration?: boolean
  readonly teams?: boolean
  readonly method?: 'password' | 'email-link' | 'both'
}

/**
 * The switches `config/auth.ts` holds for `kit` (auth's `kitFeatures`): fixed switches as the kit
 * sets them, `asked` ones from `answers` (default off), `method` ones from `answers.method`
 * (default password).
 *
 * @example
 * kitFeatures('basic').twoFactor // false
 * kitFeatures('full', { method: 'email-link' }).password // false
 */
export function kitFeatures(kit: AuthPackageKit, answers: KitAnswers = {}): KitFeatures {
  const method = answers.method ?? 'password'
  const table = KIT_SWITCHES[kit]
  const entries = KIT_FEATURE_KEYS.map((key): [KitFeature, boolean] => {
    const how = table[key] ?? 'off'
    if (how === 'on' || how === 'off') return [key, how === 'on']
    if (how === 'method')
      return [key, key === 'password' ? method !== 'email-link' : method !== 'password']
    return [key, key === 'registration' || key === 'teams' ? answers[key] === true : false]
  })
  return Object.freeze(Object.fromEntries(entries) as Record<KitFeature, boolean>)
}

/**
 * The marker comment auth keeps inside `features` (auth's `kitMarker`): `node strut auth:kit`
 * reads it to know which kit the app started from.
 *
 * @example
 * kitMarker('basic') // '// Auth kit: basic. Switch with: node strut auth:kit <api|headless|basic|full>'
 */
export function kitMarker(kit: AuthPackageKit): string {
  return `// Auth kit: ${kit}. Switch with: node strut auth:kit <api|headless|basic|full>`
}
