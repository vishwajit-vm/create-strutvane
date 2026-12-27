/**
 * The question engine with a scripted prompter: Recommended vs Custom, the order, `when` rules,
 * the review screen and "Change an answer".
 */
import { describe, expect, it, vi } from 'vitest'
import type { Answers } from '../src/options.ts'
import { CANCEL, CancelledError } from '../src/prompter.ts'
import { QUESTIONS } from '../src/question-registry.ts'
import { askMissing, pruneAnswers, review, reviewLines } from '../src/questions.ts'
import { CUSTOM_ANSWERS, RECOMMENDED_ANSWERS, scriptedPrompter } from './helpers/fakes.ts'

// The catalogue engine (follow-ups, --preview-catalogue, refusals with a plan) is driven here by
// the hub's spike 21 seed: its made-up entries cover every follow-up shape and keep the packages
// these tests name unreleased. The shipped snapshot lists only real packages and has its own tests
// in test/catalogue.test.ts ("the shipped catalogue snapshot").
vi.mock('../src/data/catalogue.json', async () => ({
  default: (await import('./fixtures/catalogue-preview.json', { with: { type: 'json' } })).default,
}))

const context = { cwd: '/code', targetProblem: () => undefined }

describe('Recommended mode (the default)', () => {
  it('asks the 7 starred questions of 0.2 after the name and the opener (#58, RFC-0030 auth kit)', async () => {
    const { prompter, asked } = scriptedPrompter({ ...RECOMMENDED_ANSWERS, name: 'my-app' })
    const answers = await askMissing({}, prompter, context)
    // "AI assistants" (★) appears once @strutvane/agent-tools is published (decision #3).
    expect(asked).toEqual([
      'name',
      'mode',
      'authKit',
      'stack',
      'design',
      'auth',
      'teams',
      'database',
      'docker',
    ])
    const { agents: _agents, ...rest } = RECOMMENDED_ANSWERS
    expect(answers).toEqual({ ...rest, name: 'my-app', docker: true })
  })

  it('with --preview-catalogue the 8th starred question (AI assistants) is asked too', async () => {
    const { prompter, asked } = scriptedPrompter({ ...RECOMMENDED_ANSWERS, name: 'my-app' })
    await askMissing({ previewCatalogue: true }, prompter, context)
    expect(asked.at(-1)).toBe('agents')
    expect(asked).toHaveLength(10)
  })

  it('the opener counts the questions from the registry', async () => {
    const { prompter, messages } = scriptedPrompter({ ...RECOMMENDED_ANSWERS, name: 'acme' })
    await askMissing({}, prompter, context)
    expect(messages[1]).toBe('How do you want to set up acme?')
    const select = QUESTIONS.find((q) => q.id === 'mode')
    expect(select?.flag?.usage).toBe('--mode recommended|custom')
  })

  it('still asks what an earlier answer made necessary: your own server and its password', async () => {
    const { prompter, asked } = scriptedPrompter({
      ...RECOMMENDED_ANSWERS,
      name: 'my-app',
      docker: 'host',
      dbHost: '',
      dbPort: '3307',
      dbName: 'shop',
      dbUser: '',
      dbPassword: "pa ss'#word",
    })
    const answers = await askMissing({}, prompter, context)
    expect(asked).toEqual([
      'name',
      'mode',
      'authKit',
      'stack',
      'design',
      'auth',
      'teams',
      'database',
      'docker',
      'dbHost',
      'dbPort',
      'dbName',
      'dbUser',
      'dbPassword',
    ])
    expect(answers).toMatchObject({
      docker: false,
      dbHost: '127.0.0.1',
      dbPort: 3307,
      dbName: 'shop',
      dbUser: 'root',
      dbPassword: "pa ss'#word",
    })
  })

  it('skips design for an API-only project', async () => {
    const { prompter, asked } = scriptedPrompter({
      ...RECOMMENDED_ANSWERS,
      name: 'my-app',
      stack: 'api',
      auth: 'magic-link',
    })
    await askMissing({}, prompter, context)
    expect(asked).toEqual([
      'name',
      'mode',
      'authKit',
      'stack',
      'auth',
      'teams',
      'database',
      'docker',
    ])
  })

  // Acceptance B-20: "No sign-in" as a sign-in method made an app nobody could call. RFC-0030
  // makes it the none kit (no auth package, deny by default); the method question points there.
  it('"No sign-in" is the none kit, not a sign-in method', () => {
    const question = QUESTIONS.find((q) => q.id === 'auth')
    expect(question?.flag?.usage).toBe('--sign-in email|magic-link')
    expect(question?.availabilityProblem({ auth: 'none' })).toMatch(/use --auth-kit none/)
    // A project stored with it earlier keeps it on resume (settle only moves off missing packages).
    expect(question?.settle({ auth: 'none' })).toEqual({ auth: 'none' })
    expect(question?.unreleased?.({})).toEqual(['--sign-in none'])
  })

  it('never asks what was given as a flag', async () => {
    const { prompter, asked } = scriptedPrompter(RECOMMENDED_ANSWERS)
    await askMissing(
      {
        name: 'given',
        mode: 'recommended',
        authKit: 'full',
        database: 'sqlite',
        docker: false,
        agents: false,
      },
      prompter,
      context,
    )
    expect(asked).toEqual(['stack', 'design', 'auth', 'teams'])
  })

  it('explains what teams mean on MySQL right after the database answer', async () => {
    const { prompter, infos } = scriptedPrompter({
      ...RECOMMENDED_ANSWERS,
      name: 'x',
      teams: true,
      database: 'mysql',
    })
    await askMissing({}, prompter, context)
    expect(infos.join('\n')).toMatch(/Teams on MySQL: .*ORM tenant scope/)
  })
})

describe('Custom mode', () => {
  it('asks every question of 0.2 in blueprint order; the unreleased ones are hidden (#3, #108)', async () => {
    const { prompter, asked, infos } = scriptedPrompter(CUSTOM_ANSWERS)
    await askMissing({}, prompter, context)
    expect(asked).toEqual([
      'name',
      'mode',
      'authKit',
      'stack',
      'design',
      'ui',
      'auth',
      'security',
      'apiAccess',
      'roles',
      'teams',
      'database',
      'docker',
      'adminEmail',
      'adminPasswordMode',
      'sampleData',
      'mailer',
      'locale',
      'timezone',
      'currency',
      'testing',
      'git',
      'ci',
      'securityProfile',
      'uiLanguages',
      'appearance',
      'pwa',
      'deploy',
      'editor',
      'devContainer',
    ])
    expect(infos).toContain('── Sign-in ──')
    expect(infos).not.toContain('── AI ──')
  })

  it('with --preview-catalogue asks every question in blueprint order, with group headers', async () => {
    const { prompter, asked, infos } = scriptedPrompter(CUSTOM_ANSWERS)
    await askMissing({ previewCatalogue: true }, prompter, context)
    expect(asked).toEqual([
      'name',
      'mode',
      'authKit',
      'stack',
      'design',
      'ui',
      'auth',
      'security',
      'social',
      'apiAccess',
      'roles',
      'teams',
      'database',
      'docker',
      'adminEmail',
      'adminPasswordMode',
      'sampleData',
      'cache',
      'storage',
      'mailer',
      'locale',
      'timezone',
      'currency',
      'features',
      'featuresSearch',
      'testing',
      'agents',
      'git',
      'ci',
      'securityProfile',
      'activityLog',
      'ai',
      'mcpServer',
      'uiLanguages',
      'appearance',
      'pwa',
      'liveUpdates',
      'monitoring',
      'deploy',
      'editor',
      'devContainer',
    ])
    expect(infos).toContain('── Sign-in ──')
    expect(infos).toContain('── Ops ──')
  })

  it('asks a question that a later answer switched on (teams → SSO and team resolver)', async () => {
    const { prompter, asked } = scriptedPrompter({
      ...CUSTOM_ANSWERS,
      teams: true,
      database: 'postgres',
    })
    const answers = await askMissing({ previewCatalogue: true }, prompter, context)
    expect(asked.indexOf('sso')).toBeGreaterThan(asked.indexOf('teams'))
    expect(asked).toContain('tenantResolver')
    expect(answers).toMatchObject({ teams: true, sso: false, tenantResolver: 'switcher' })
  })

  it('asks for the AI provider only after "yes" to AI features, and never for a key', async () => {
    const { prompter, asked, prompts } = scriptedPrompter({
      ...CUSTOM_ANSWERS,
      ai: true,
      aiProvider: 'openai',
    })
    const answers = await askMissing({ previewCatalogue: true }, prompter, context)
    expect(asked.indexOf('aiProvider')).toBe(asked.indexOf('ai') + 1)
    expect(answers.aiProvider).toBe('openai')
    // Free text is where a key could be typed: no free-text question mentions one.
    const typed = prompts.filter((p) => p.kind !== 'choice')
    expect(typed.length).toBeGreaterThan(0)
    for (const prompt of typed)
      expect(prompt.message).not.toMatch(/api[\s_-]?key|secret|token|credential/i)
  })

  it('asks a typed admin password only for "type it", masked, at least 12 characters', async () => {
    const { prompter, asked, infos } = scriptedPrompter({
      ...CUSTOM_ANSWERS,
      adminPasswordMode: 'type',
      adminPassword: ['short', 'a-long-enough-secret'],
    })
    const answers = await askMissing({}, prompter, context)
    expect(asked.filter((id) => id === 'adminPassword')).toHaveLength(2)
    expect(infos).toContain('Please use at least 12 characters.')
    expect(answers.adminPassword).toBe('a-long-enough-secret')
  })

  it('email link sign-in has an admin email but no admin password question', async () => {
    const { prompter, asked } = scriptedPrompter({ ...CUSTOM_ANSWERS, auth: 'magic-link' })
    await askMissing({}, prompter, context)
    expect(asked).toContain('adminEmail')
    expect(asked).not.toContain('adminPasswordMode')
  })

  it('turns Ctrl+C into CancelledError', async () => {
    const { prompter } = scriptedPrompter({ name: 'x', mode: CANCEL })
    await expect(askMissing({}, prompter, context)).rejects.toBeInstanceOf(CancelledError)
  })

  it('rejects a folder that already has files, at the name question', async () => {
    const { prompter } = scriptedPrompter(CUSTOM_ANSWERS)
    const busy = {
      cwd: '/code',
      targetProblem: () => '/code/my-app already exists and is not empty.',
    }
    await expect(askMissing({}, prompter, busy)).rejects.toThrow(/already exists and is not empty/)
  })
})

describe('review screen', () => {
  it('lists every answer that applies, defaults included, grouped', () => {
    const answers: Answers = {
      name: 'my-app',
      teams: true,
      database: 'mysql',
      previewCatalogue: true,
    }
    const text = reviewLines(answers, '/code').join('\n')
    expect(text).toMatch(/^Folder\s+/)
    for (const line of [
      /^Database\s+MySQL$/m,
      /^Docker\s+yes/m,
      /^Design\s+crisp \(@strutvane\/design-crisp\)$/m,
      /^Auth kit\s+/m,
      /^Sign-in security\s+2FA, email verification, passkeys$/m,
      /^Extra features\s+none$/m, // nothing pre-selected (DEFAULTS.features, 2026-12-13)
      /^Deploy to\s+decide later$/m,
      /^Dev container\s+no$/m,
      /^Activity history\s+yes$/m,
      /^Sign-in$/m,
      /^Ops$/m,
    ]) {
      expect(text).toMatch(line)
    }
    expect(text).toMatch(/Teams on MySQL/)
    // Without the preview, questions about unreleased packages are not in the review at all.
    const released = reviewLines({ ...answers, previewCatalogue: false }, '/code').join('\n')
    expect(released).not.toMatch(/^Extra features/m)
    expect(released).not.toMatch(/^Activity history/m)
  })

  it('shows secrets as "(hidden)", never their value', () => {
    const text = reviewLines(
      {
        name: 'my-app',
        docker: false,
        dbPassword: 'hunter2-hunter2',
        adminPasswordMode: 'type',
        adminPassword: 'correct-horse-battery',
      },
      '/code',
    ).join('\n')
    expect(text).not.toContain('hunter2')
    expect(text).not.toContain('correct-horse')
    expect(text).toMatch(/Database password\s+\(hidden\)/)
  })

  it('creates on "Create it", and "Cancel" throws CancelledError', async () => {
    expect(
      (await review({ name: 'my-app' }, scriptedPrompter({ review: 'create' }).prompter, context))
        .name,
    ).toBe('my-app')
    await expect(
      review({ name: 'x' }, scriptedPrompter({ review: 'cancel' }).prompter, context),
    ).rejects.toBeInstanceOf(CancelledError)
  })

  it('"Change an answer" can change a defaulted (unasked) question too', async () => {
    const { prompter, asked } = scriptedPrompter({
      review: ['change', 'create'],
      change: 'deploy',
      deploy: 'docker',
    })
    const given = {
      name: 'my-app',
      mode: 'recommended',
      authKit: 'full',
      stack: 'full',
      design: 'crisp',
      auth: 'email',
      teams: false,
      database: 'sqlite',
      docker: false,
      agents: true,
    } as const
    const answers = await review(given, prompter, context)
    expect(answers.deploy).toBe('docker')
    expect(asked).toEqual(['review', 'change', 'deploy', 'review'])
  })

  it('"Change an answer" re-asks one question and settles what it affects', async () => {
    // Without Docker, switch MySQL → SQLite: the connection answers no longer apply and are dropped.
    const { prompter, asked } = scriptedPrompter({
      review: ['change', 'create'],
      change: 'database',
      database: 'sqlite',
    })
    const full = {
      name: 'my-app',
      mode: 'recommended',
      authKit: 'none',
      agents: false,
    } as const
    const answers = await review(
      {
        ...full,
        database: 'mysql',
        docker: false,
        dbHost: 'db.local',
        dbPort: 3306,
        dbName: 'x',
        dbUser: 'x',
        dbPassword: 'x',
      },
      prompter,
      context,
    )
    expect(answers.database).toBe('sqlite')
    expect(answers.dbHost).toBeUndefined()
    expect(answers.dbPassword).toBeUndefined()
    expect(asked).toEqual(['review', 'change', 'database', 'review'])
  })

  it('asks questions that newly apply after a change (Docker → without Docker asks the connection)', async () => {
    const { prompter, asked } = scriptedPrompter({
      review: ['change', 'create'],
      change: 'docker',
      docker: 'host',
      dbHost: 'db.local',
      dbPort: '',
      dbName: '',
      dbUser: '',
      dbPassword: 'secret',
    })
    const full = {
      name: 'my-app',
      mode: 'recommended',
      authKit: 'none',
      agents: false,
    } as const
    const answers = await review({ ...full, database: 'postgres', docker: true }, prompter, context)
    expect(answers).toMatchObject({
      database: 'postgres',
      docker: false,
      dbHost: 'db.local',
      dbPort: 5432,
    })
    expect(asked).toEqual([
      'review',
      'change',
      'docker',
      'dbHost',
      'dbPort',
      'dbName',
      'dbUser',
      'dbPassword',
      'review',
    ])
  })

  it('prunes answers that no longer apply', () => {
    expect(
      pruneAnswers({
        stack: 'api',
        ui: 'admin',
        design: 'vivid',
        pwa: true,
        auth: 'none',
        teams: true,
        sso: true,
      }),
    ).toEqual({ authKit: 'none' }) // a stored "no sign-in" keeps the none kit (RFC-0030)
    expect(
      pruneAnswers({ authKit: 'basic', stack: 'api', ui: 'admin', design: 'vivid', teams: true }),
    ).toEqual({ authKit: 'basic', stack: 'api', teams: true })
    expect(pruneAnswers({ ai: false, aiProvider: 'openai' })).toEqual({ ai: false })
  })
})

// Regression (class: an edit prompt that does not start on the current value). Driven in a real
// terminal: "Change an answer" re-asked the design starting on the default (Crisp) although Vivid
// was chosen, so pressing Enter silently changed the answer back.
describe('"Change an answer" starts on the current answer', () => {
  it('keeps the chosen design highlighted, so Enter changes nothing', async () => {
    const { prompter, initials } = scriptedPrompter({
      review: ['change', 'create'],
      change: 'design',
      design: 'vivid',
    })
    const answers = await review(
      {
        name: 'my-app',
        mode: 'recommended',
        authKit: 'full',
        stack: 'full',
        design: 'vivid',
        auth: 'email',
        teams: false,
        database: 'sqlite',
        docker: false,
        agents: true,
      },
      prompter,
      { cwd: '/code', targetProblem: () => undefined },
    )
    expect(initials['design']).toBe('vivid')
    expect(answers.design).toBe('vivid')
  })
})
