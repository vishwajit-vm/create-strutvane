/**
 * Auth kits (hub RFC-0030): `--auth-kit none|api|headless|basic|full` (and `--auth <kit>` after
 * "--"), what each kit installs, the files it produces, the migrate steps, the Ready box, and the
 * combinations a kit refuses. The kit table is data (`src/auth-kits.ts`) and the switches are
 * auth's table (`src/auth-kit-features.ts`), so these tests check every kit through the same
 * loop instead of one hand-written case per kit.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { parseCommandLine } from '../src/args.ts'
import { KIT_FEATURE_KEYS, kitFeatures } from '../src/auth-kit-features.ts'
import {
  AUTH_KIT_SPECS,
  AUTH_KITS,
  type AuthKit,
  authKitSpec,
  kitApiAccess,
  kitSecurity,
} from '../src/auth-kits.ts'
import { equivalentCommand, readyLines } from '../src/finish.ts'
import { type Answers, OptionsError, resolveOptions } from '../src/options.ts'
import { projectPackages, QUESTIONS } from '../src/question-registry.ts'
import { reviewLines } from '../src/questions.ts'
import type { CommandResult, CommandSpec } from '../src/spawn.ts'
import { migrateStep } from '../src/steps/migrate.ts'
import type { StepContext } from '../src/steps/types.ts'
import { configAuth } from '../src/templates/app-files.ts'
import { renderProject } from '../src/templates/project.ts'
import { tempFolder } from './helpers/fakes.ts'

vi.mock('../src/data/catalogue.json', async () => ({
  default: (await import('./fixtures/catalogue-preview.json', { with: { type: 'json' } })).default,
}))

const options = (answers: Answers = {}) =>
  resolveOptions({ name: 'acme', database: 'sqlite', ...answers }, join('C:', 'code'))
const files = (answers: Answers = {}) => renderProject(options(answers))
const file = (answers: Answers, path: string): string | undefined =>
  files(answers).find((f) => f.path === path)?.content
const problems = (answers: Answers): readonly string[] => {
  try {
    options(answers)
    return []
  } catch (error) {
    if (error instanceof OptionsError) return error.problems
    throw error
  }
}
const withSignIn = AUTH_KITS.filter((kit) => authKitSpec(kit).authKit !== undefined)

describe('the kit table', () => {
  it('lists every kit once, in question order, full last and the default', () => {
    expect(AUTH_KIT_SPECS.map((kit) => kit.value)).toEqual([...AUTH_KITS])
    expect(options().authKit).toBe('full')
  })

  it('every label fits the 74-character limit of the question list', () => {
    for (const kit of AUTH_KIT_SPECS) expect(kit.label.length, kit.value).toBeLessThanOrEqual(74)
  })

  it("the defaults of the security and API questions come from auth's switches", () => {
    for (const kit of withSignIn) {
      const preset = kitFeatures(authKitSpec(kit).authKit ?? 'full')
      expect(kitSecurity(kit).includes('2fa'), kit).toBe(preset.twoFactor)
      expect(kitSecurity(kit).includes('passkeys'), kit).toBe(preset.passkeys)
      expect(kitSecurity(kit).includes('verification'), kit).toBe(preset.emailVerification)
      // Public sign-up is never a kit's default (review F-02).
      expect(kitSecurity(kit), kit).not.toContain('registration')
      expect(kitApiAccess(kit) === 'tokens', kit).toBe(preset.apiTokens)
    }
    expect(kitSecurity('none')).toEqual([])
    expect(kitApiAccess('none')).toBe('none')
  })

  it("matches auth's documented switches (auth#45, RFC-0030 §1.1)", () => {
    expect(kitFeatures('api')).toMatchObject({
      password: true,
      emailLink: false,
      registration: false,
      emailVerification: false,
      twoFactor: false,
      passkeys: false,
      apiTokens: true,
      browserSessions: false,
      screens: false,
    })
    expect(kitFeatures('headless')).toMatchObject({ twoFactor: true, screens: false })
    expect(kitFeatures('basic')).toMatchObject({
      twoFactor: false,
      apiTokens: false,
      screens: true,
    })
    expect(kitFeatures('full')).toMatchObject({ twoFactor: true, passkeys: true, screens: true })
    expect(kitFeatures('full', { method: 'email-link' })).toMatchObject({
      password: false,
      emailLink: true,
    })
    for (const kit of ['api', 'headless', 'basic', 'full'] as const)
      expect(kitFeatures(kit).impersonation, kit).toBe(false)
  })
})

describe.each(AUTH_KITS)('the %s kit', (kit: AuthKit) => {
  const spec = authKitSpec(kit)
  const signIn = spec.authKit !== undefined

  it('installs @strutvane/auth only with sign-in, and the UI only where it has screens', () => {
    const resolved = options({ authKit: kit })
    const packages = projectPackages({ name: 'acme', database: 'sqlite', authKit: kit })
    expect(packages.includes('@strutvane/auth')).toBe(signIn)
    expect(packages.includes('@strutvane/ui')).toBe(spec.screens)
    expect(resolved.stack).toBe(spec.screens ? 'full' : 'api')
    expect(resolved.auth === 'none').toBe(!signIn)
    const dependencies = JSON.parse(file({ authKit: kit }, 'package.json') ?? '{}') as {
      dependencies: Record<string, string>
    }
    expect('@strutvane/auth' in dependencies.dependencies).toBe(signIn)
  })

  it('writes config/auth.ts with the kit switches (or none at all)', () => {
    const source = file({ authKit: kit }, 'config/auth.ts')
    if (!signIn) {
      expect(source).toBeUndefined()
      expect(() => configAuth(options({ authKit: kit }))).toThrow(/never for none/)
      return
    }
    const expected = kitFeatures(spec.authKit ?? 'full')
    expect(source).toContain(`// Auth kit: ${spec.authKit}. Switch with: node strut auth:kit`)
    for (const key of KIT_FEATURE_KEYS) expect(source).toContain(`    ${key}: ${expected[key]},`)
    expect(source).not.toContain('passwordReset')
  })

  it('writes the first admin and its seeder only with sign-in', () => {
    const env = file({ authKit: kit }, '.env.example') ?? ''
    expect(env.includes('SEED_ADMIN_EMAIL')).toBe(signIn)
    expect(files({ authKit: kit }).some((f) => f.path === 'database/seeders/admin.seeder.ts')).toBe(
      signIn,
    )
    expect(
      file({ authKit: kit }, 'database/seeders/database.seeder.ts')?.includes('AdminSeeder'),
    ).toBe(signIn)
  })

  it('README names the kit; the none kit says how sign-in is added later', () => {
    const readme = file({ authKit: kit }, 'README.md') ?? ''
    expect(readme).toContain(`Auth kit: ${spec.short}.`)
    expect(readme.includes('node strut install:auth')).toBe(!signIn)
  })

  it('copies auth migrations before migrate only with sign-in', async () => {
    const calls: string[] = []
    const directory = tempFolder('s13-kit-')
    const spawn = async (command: CommandSpec): Promise<CommandResult> => {
      calls.push(command.args[1] ?? '')
      return { code: 0, output: '', notFound: false }
    }
    const context: Partial<StepContext> = {
      directory,
      options: options({ authKit: kit, docker: false }),
      spawn,
      execPath: process.execPath,
      logFile: join(directory, 'setup.log'),
      generatePassword: () => 'Abcd-Efgh-Jkmn-Pqrs', // trufflehog:ignore
      typedAdminPassword: undefined,
    }
    expect((await migrateStep.run(context as StepContext)).status).toBe('done')
    expect(calls.includes('auth:migration')).toBe(signIn)
    expect(calls.at(-1)).toBe('migrate')
    expect(calls.indexOf('auth:migration')).toBeLessThan(calls.indexOf('migrate'))
  })

  it('the Ready box and the review show the kit; the repeat command keeps it', () => {
    const cwd = tempFolder('s13-kit-ready-')
    const resolved = resolveOptions({ name: 'acme', database: 'sqlite', authKit: kit }, cwd)
    mkdirSync(resolved.directory, { recursive: true })
    writeFileSync(join(resolved.directory, '.env'), 'APP_URL=http://localhost:3000\n')
    const lines = readyLines(resolved, [], true, false, cwd)
    expect(lines.some((line) => line.startsWith('Admin'))).toBe(signIn)
    expect(lines.some((line) => line.includes('npm install @strutvane/auth'))).toBe(!signIn)
    expect(equivalentCommand(resolved)).toContain(`--auth-kit ${kit}`)
    expect(reviewLines({ name: 'acme', authKit: kit }, join('C:', 'code')).join('\n')).toContain(
      spec.short,
    )
  })

  it('--auth-kit and --auth (after "--") both choose it', () => {
    expect(parseCommandLine(['acme', '--auth-kit', kit]).answers.authKit).toBe(kit)
    const old = parseCommandLine(['acme', '--auth', kit])
    expect(old.answers.authKit).toBe(kit)
    expect(old.notices.join('\n')).toContain('--auth is now --auth-kit')
  })
})

describe('the old --auth flag', () => {
  it('a sign-in method still goes to --sign-in, under the default kit', () => {
    const parsed = parseCommandLine(['acme', '--auth', 'magic-link'])
    expect(parsed.answers).toMatchObject({ auth: 'magic-link' })
    expect(parsed.answers.authKit).toBeUndefined()
    expect(parsed.notices.join('\n')).toContain('--auth is now --sign-in')
  })

  it('refuses --auth next to the flag it now stands for', () => {
    expect(() => parseCommandLine(['acme', '--auth', 'none', '--auth-kit', 'full'])).toThrow(
      /--auth is the old name of --auth-kit/,
    )
    expect(() => parseCommandLine(['acme', '--auth', 'email', '--sign-in', 'email'])).toThrow(
      /--auth is the old name of --sign-in/,
    )
  })

  it('--sign-in none is refused with the kit to use instead', () => {
    expect(() => parseCommandLine(['acme', '--sign-in', 'none'])).toThrow(/--auth-kit none/)
  })

  it('an unknown kit lists the kits', () => {
    expect(() => parseCommandLine(['acme', '--auth-kit', 'jetstream'])).toThrow(
      /none, api, headless, basic, full/,
    )
  })
})

describe('what a kit refuses (RFC-0030 §1, §4)', () => {
  it.each(['none', 'api', 'headless'] as const)('%s has no admin screens', (kit) => {
    expect(problems({ authKit: kit, stack: 'full' }).join('\n')).toContain(
      `the ${kit} auth kit has no admin screens`,
    )
    expect(problems({ authKit: kit, design: 'vivid' }).length).toBeGreaterThan(0)
  })

  it('none has no sign-in, admin, teams, social login or API access', () => {
    for (const answers of [
      { auth: 'email' },
      { adminEmail: 'boss@acme.test' },
      { teams: true },
      { social: ['github'] },
      { apiAccess: 'tokens' },
      { roles: 'admin-member' },
    ] satisfies Answers[])
      expect(problems({ authKit: 'none', ...answers }), JSON.stringify(answers)).not.toEqual([])
  })

  it('api signs in with a password only and has no social login (Sanctum-style)', () => {
    expect(problems({ authKit: 'api', auth: 'magic-link' }).join('\n')).toContain(
      'signs in with a password only',
    )
    expect(problems({ authKit: 'api', social: ['github'] }).join('\n')).toContain(
      'has no social login',
    )
  })

  it('a kit with sign-in refuses "no sign-in"', () => {
    expect(problems({ authKit: 'basic', auth: 'none' }).join('\n')).toContain('--auth-kit none')
  })

  it.each(['api', 'headless', 'basic', 'full'] as const)(
    "auth's teams switch always follows the teams answer (%s)",
    (kit) => {
      for (const teams of [true, false])
        expect(configAuth(options({ authKit: kit, teams }))).toContain(`    teams: ${teams},`)
    },
  )

  it('Custom answers still change a kit: teams on basic, 2FA on api, no tokens on full', () => {
    expect(options({ authKit: 'basic', teams: true }).teams).toBe(true)
    expect(configAuth(options({ authKit: 'api', security: ['2fa'] }))).toContain('twoFactor: true,')
    expect(configAuth(options({ authKit: 'full', apiAccess: 'none' }))).toContain(
      'apiTokens: false,',
    )
    expect(configAuth(options({ authKit: 'full', auth: 'magic-link' }))).toContain(
      'emailLink: true,',
    )
  })
})

describe('questions', () => {
  const question = (id: string) => {
    const found = QUESTIONS.find((q) => q.id === id)
    if (found === undefined) throw new Error(`no question ${id}`)
    return found
  }

  it('the kit is asked in Recommended mode, before the stack', () => {
    const ids = QUESTIONS.map((q) => q.id)
    expect(question('authKit').recommended).toBe(true)
    expect(ids.indexOf('authKit')).toBeLessThan(ids.indexOf('stack'))
  })

  it('a kit hides what it decides: stack, method, teams, social', () => {
    const none: Answers = { authKit: 'none' }
    for (const id of ['stack', 'auth', 'security', 'social', 'apiAccess', 'roles', 'teams'])
      expect(question(id).when(none), id).toBe(false)
    expect(question('stack').when({ authKit: 'api' })).toBe(false)
    expect(question('auth').when({ authKit: 'api' })).toBe(false)
    expect(question('social').when({ authKit: 'api' })).toBe(false)
    expect(question('teams').when({ authKit: 'basic' })).toBe(false)
    expect(question('teams').when({ authKit: 'basic', mode: 'custom' })).toBe(true)
    expect(question('teams').when({ authKit: 'full' })).toBe(true)
    expect(question('auth').when({ authKit: 'headless' })).toBe(true)
  })

  it('a project stored before kits with "no sign-in" resumes as the none kit', () => {
    // strutvane.json of an older project: auth none, and the old rule's apiAccess tokens.
    const resolved = options({ auth: 'none', apiAccess: 'tokens' })
    expect(resolved).toMatchObject({ authKit: 'none', auth: 'none', apiAccess: 'none' })
  })
})
