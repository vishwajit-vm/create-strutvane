/**
 * Auth kits (hub RFC-0030 §1): what the installer needs to know about each kit, in ONE table.
 *
 * A kit is only a preset. It picks whether `@strutvane/auth` is installed at all, whether the
 * admin screens (`@strutvane/ui`) may be added, which sign-in questions are asked, and the
 * starting values of the per-feature answers. Those answers become the `features` block of
 * `config/auth.ts`: auth never sees the kit name, only its switches, so there is one engine and
 * one code path to secure and test. Which switch each kit sets is auth's table, read through the
 * adapter `auth-kit-features.ts`; this file adds only what the installer decides (the `none` kit,
 * screens, the questions, the wording).
 *
 * Why a table and not code per kit: the question registry, the option rules, the review and the
 * README all read {@link authKitSpec}, so adding or changing a kit is one entry here and nothing
 * else (no `if (kit === 'basic')` anywhere).
 *
 * Laravel analogues, for people who know them: `api` is Sanctum, `headless` Fortify, `basic`
 * Breeze, `full` Jetstream. `none` is the plain framework.
 *
 * @module
 */
import { type AuthPackageKit, type KitFeatures, kitFeatures } from './auth-kit-features.ts'
import type { ApiAccess, SignInSecurity } from './options.ts'

/** The kits, in the order the question lists them. */
export const AUTH_KITS = ['none', 'api', 'headless', 'basic', 'full'] as const
/** One of {@link AUTH_KITS}. */
export type AuthKit = (typeof AUTH_KITS)[number]

/** Everything the installer decides for one kit. */
export interface AuthKitSpec {
  readonly value: AuthKit
  /** The line in the question (at most 74 characters, like every label). */
  readonly label: string
  /** The review wording. */
  readonly short: string
  /** Auth's kit, or `undefined` for `none` (`@strutvane/auth` is not installed). */
  readonly authKit: AuthPackageKit | undefined
  /**
   * May the app have the admin screens (`@strutvane/ui`)? `api` and `headless` are for your own
   * frontend, and `none` has no sign-in: their apps are API-only (RFC-0030 §1, §4).
   */
  readonly screens: boolean
  /** Is the sign-in method asked (password or email link)? `api` signs in with a password only. */
  readonly methodAsked: boolean
  /** Is the teams question asked in Recommended mode (Custom asks it for every kit with sign-in)? */
  readonly teamsAsked: boolean
  /** May social login be added (`@strutvane/social-login`, RFC-0030 §6: not with `api`)? */
  readonly social: boolean
}

/** The kits (RFC-0030 §1). Registration is never on by default (review F-02). */
const KITS: readonly AuthKitSpec[] = Object.freeze([
  {
    value: 'none',
    label: 'None       Framework only: no accounts, no sign-in, API-only app',
    short: 'none (framework only, no sign-in)',
    authKit: undefined,
    screens: false,
    methodAsked: false,
    teamsAsked: false,
    social: false,
  },
  {
    value: 'api',
    label: 'API        Tokens and SPA sessions for your own frontend (Sanctum-like)',
    short: 'api (tokens + SPA sessions, Sanctum-like)',
    authKit: 'api',
    screens: false,
    methodAsked: false,
    teamsAsked: false,
    social: false,
  },
  {
    value: 'headless',
    label: 'Headless   Every sign-in route, no screens (Fortify-like)',
    short: 'headless (sign-in routes, no screens, Fortify-like)',
    authKit: 'headless',
    screens: false,
    methodAsked: true,
    teamsAsked: true,
    social: true,
  },
  {
    value: 'basic',
    label: 'Basic      Sign-in, reset, verify email, simple screens (Breeze-like)',
    short: 'basic (sign-in screens, Breeze-like)',
    authKit: 'basic',
    screens: true,
    methodAsked: true,
    teamsAsked: false,
    social: true,
  },
  {
    value: 'full',
    label: 'Full       Basic + 2FA, passkeys, API tokens, teams (Jetstream-like)',
    short: 'full (2FA, passkeys, API tokens, teams; Jetstream-like)',
    authKit: 'full',
    screens: true,
    methodAsked: true,
    teamsAsked: true,
    social: true,
  },
])

/** Every kit, in question order. */
export const AUTH_KIT_SPECS: readonly AuthKitSpec[] = KITS

/**
 * Everything one kit decides.
 *
 * @example
 * authKitSpec('basic').screens // true
 * authKitSpec('api').methodAsked // false
 */
export function authKitSpec(kit: AuthKit): AuthKitSpec {
  const found = KITS.find((spec) => spec.value === kit)
  // Unreachable while AuthKit is derived from AUTH_KITS; kept so a bad cast fails loudly.
  if (found === undefined) throw new Error(`Unknown auth kit "${kit}"`)
  return found
}

/** Does this kit install `@strutvane/auth` (can people sign in)? */
export const kitHasSignIn = (kit: AuthKit): boolean => authKitSpec(kit).authKit !== undefined

/** The kit's switches before any answer (`undefined` for `none`). */
function presetOf(kit: AuthKit): KitFeatures | undefined {
  const authKit = authKitSpec(kit).authKit
  return authKit === undefined ? undefined : kitFeatures(authKit)
}

/**
 * The sign-in security answer a kit starts from (question 6), read from auth's switches.
 * Public registration is never in it (an `asked` switch, off by default).
 *
 * @example
 * kitSecurity('full') // ['2fa', 'verification', 'passkeys']
 * kitSecurity('api') // []
 */
export function kitSecurity(kit: AuthKit): readonly SignInSecurity[] {
  const preset = presetOf(kit)
  if (preset === undefined) return Object.freeze([])
  const picked: SignInSecurity[] = []
  if (preset.twoFactor) picked.push('2fa')
  if (preset.emailVerification) picked.push('verification')
  if (preset.passkeys) picked.push('passkeys')
  return Object.freeze(picked)
}

/**
 * The API access a kit starts from (question 9): personal access tokens when auth's `apiTokens`
 * switch is on, else none.
 *
 * @example
 * kitApiAccess('basic') // 'none'
 */
export function kitApiAccess(kit: AuthKit): ApiAccess {
  return presetOf(kit)?.apiTokens === true ? 'tokens' : 'none'
}

/**
 * The kits that may have admin screens, as words for messages.
 *
 * @example
 * kitsWithScreens() // 'basic or full'
 */
export function kitsWithScreens(): string {
  return KITS.filter((spec) => spec.screens)
    .map((spec) => spec.value)
    .join(' or ')
}

/**
 * Is this text one of the kits?
 *
 * @example
 * isAuthKit('headless') // true
 * isAuthKit('email') // false
 */
export function isAuthKit(value: unknown): value is AuthKit {
  return typeof value === 'string' && (AUTH_KITS as readonly string[]).includes(value)
}
