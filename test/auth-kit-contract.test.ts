/**
 * Contract test: the installer's copy of auth's kit table (`src/auth-kit-features.ts`) against the
 * PUBLISHED `@strutvane/auth/kits` (hub RFC-0030 §1.1, first released in auth 0.5.7).
 *
 * Why a copy plus a test, not an import: the installer has no run-time dependency besides
 * `@clack/prompts` (decision B8: it runs before any app exists and must stay small), so it may not
 * import `@strutvane/auth`. The copy decides what `config/auth.ts` holds in every generated app,
 * and `node strut auth:kit` / `install:auth --kit` read the same switches from auth itself, so the
 * two must never drift. `@strutvane/auth` is a devDependency (pinned; Dependabot's dev group bumps
 * it), so a new auth release that changes a kit fails here before an installer release ships a
 * different table.
 *
 * What it checks: the switch keys and their order, the kit names, the default kit, every kit's
 * switches for every answer (sign-up × teams × sign-in method), the `screens` flag the installer's
 * kit table relies on, and the marker line `auth:kit` reads.
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  AUTH_KIT_NAMES,
  DEFAULT_AUTH_KIT,
  KIT_FEATURE_KEYS as PUBLISHED_KEYS,
  AUTH_KITS as PUBLISHED_KITS,
  kitFeatures as publishedKitFeatures,
} from '@strutvane/auth/kits'
import { describe, expect, it } from 'vitest'
import {
  type AuthPackageKit,
  KIT_FEATURE_KEYS,
  type KitAnswers,
  kitFeatures,
  kitMarker,
} from '../src/auth-kit-features.ts'
import { AUTH_KIT_SPECS } from '../src/auth-kits.ts'
import { DEFAULTS } from '../src/options.ts'

/** The kits auth knows, from the installer's own table (`none` means auth is not installed). */
const INSTALLER_PACKAGE_KITS: readonly AuthPackageKit[] = AUTH_KIT_SPECS.flatMap((spec) =>
  spec.authKit === undefined ? [] : [spec.authKit],
)

/** Every answer a kit's `asked` and `method` switches can get, plus "nothing answered". */
const ANSWERS: readonly KitAnswers[] = [
  {},
  ...[false, true].flatMap((registration) =>
    [false, true].flatMap((teams) =>
      (['password', 'email-link', 'both'] as const).map(
        (method): KitAnswers => ({ registration, teams, method }),
      ),
    ),
  ),
]

describe('auth kits: the installer copy matches the published @strutvane/auth/kits', () => {
  it('has the same switches, in the same order (the order config/auth.ts lists them)', () => {
    expect([...KIT_FEATURE_KEYS]).toEqual([...PUBLISHED_KEYS])
  })

  it('offers exactly the kits auth knows, smallest first, and defaults to the same kit', () => {
    expect(INSTALLER_PACKAGE_KITS).toEqual([...AUTH_KIT_NAMES])
    expect(DEFAULTS.authKit).toBe(DEFAULT_AUTH_KIT)
  })

  it.each(AUTH_KIT_NAMES.flatMap((kit) => ANSWERS.map((answers) => [kit, answers] as const)))(
    'kit %s with answers %o sets the same switches',
    (kit, answers) => {
      expect(kitFeatures(kit, answers)).toEqual(publishedKitFeatures(kit, answers))
    },
  )

  it("agrees with auth on which kits have screens (the installer's ui guard relies on it)", () => {
    for (const spec of AUTH_KIT_SPECS) {
      if (spec.authKit === undefined) continue
      expect(spec.screens, spec.value).toBe(PUBLISHED_KITS[spec.authKit].screens)
      expect(kitFeatures(spec.authKit).screens, spec.value).toBe(spec.screens)
    }
  })

  it('writes the marker line node strut auth:kit reads', () => {
    // auth keeps `kitMarker` private to its commands (it is not part of `/kits`), so the check
    // reads the published `@strutvane/auth/commands` entry for the same template literal.
    const commands = readFileSync(
      fileURLToPath(import.meta.resolve('@strutvane/auth/commands')),
      'utf8',
    )
    // kitMarker('api') with the kit name put back as auth's placeholder: `// Auth kit: ${kit}. …`
    const template = kitMarker('api').replace('Auth kit: api.', `Auth kit: ${'$'}{kit}.`)
    expect(template).not.toBe(kitMarker('api'))
    expect(commands).toContain(`\`${template}\``)
  })
})
