/**
 * Decisions #3, #58, #108 and #109: a question that brings a package is shown only when that
 * package is published (the core train always is); hidden questions keep a default that can be
 * installed; their flags are refused with the package's plan unless `--preview-catalogue`.
 */
import { describe, expect, it } from 'vitest'
import { helpText, parseCommandLine } from '../src/args.ts'
import { type Answers, resolveOptions } from '../src/options.ts'
import {
  availabilityProblems,
  isOfferedFeature,
  QUESTIONS,
  settleAnswers,
  unavailableReason,
} from '../src/question-registry.ts'
import { renderProject } from '../src/templates/project.ts'

/** Answers under which every question applies (sign-in, teams, a UI, AI on, git on). */
const everythingApplies: Answers = { name: 'acme', teams: true, ai: true, git: true }
/** The questions shown, after hidden defaults settled (as the installer does). */
const visibleIds = (given: Answers) => {
  const answers = settleAnswers(given)
  return QUESTIONS.filter((q) => q.when(answers) && q.visible(answers)).map((q) => q.id)
}

describe('questions about unreleased packages (0.2)', () => {
  it('hides exactly the questions whose packages are not published (#3)', () => {
    const shown = visibleIds(everythingApplies)
    for (const hidden of ['sso', 'storage', 'ai', 'aiProvider', 'mcpServer', 'liveUpdates']) {
      expect(shown, hidden).not.toContain(hidden)
    }
    // Core-train questions and the ones that still offer a real choice stay. Social login and
    // question 22 and the cache store are asked since @strutvane/social-login 0.3.0,
    // @strutvane/health 0.2.0 and @strutvane/redis 0.2.0 are published for framework 0.4 (the
    // rebuilt catalogue, #14). Monitoring is asked since @strutvane/observability 0.1.2 is offered
    // for framework 0.5 (acceptance N-07, 0.5.1). AI assistants and activity history are asked since
    // @strutvane/agent-tools and @strutvane/activity-log 0.1.0 are published (2026-12-29).
    for (const kept of [
      'agents',
      'activityLog',
      'stack',
      'design',
      'ui',
      'auth',
      'social',
      'features',
      'cache',
      'apiAccess',
      'testing',
      'pwa',
      'deploy',
      'monitoring',
    ]) {
      expect(shown, kept).toContain(kept)
    }
  })

  it('Recommended asks 7 questions (#58) now that AI assistants can be installed, the same as the preview', () => {
    const starred = (answers: Answers) =>
      QUESTIONS.filter(
        (q) => q.recommended && q.id !== 'name' && q.id !== 'mode' && q.visible(answers),
      ).length
    expect(starred({})).toBe(7)
    expect(starred({ previewCatalogue: true })).toBe(7)
  })

  it('the remaining choices drop what needs an unreleased package (#108: vitest or none)', () => {
    expect(() => parseCommandLine(['acme', '--testing', 'vitest-playwright'])).toThrow(
      /--testing vitest-playwright: @strutvane\/browser-testing isn't available yet/,
    )
    // @strutvane/oauth-server 0.1.0 is published (2026-12-29), so its choice is taken.
    expect(parseCommandLine(['acme', '--api', 'oauth']).answers.apiAccess).toBe('oauth')
    expect(parseCommandLine(['acme', '--testing', 'none']).answers.testing).toBe('none')
  })

  it('names boolean flags without a value in the refusal', () => {
    expect(availabilityProblems({ sso: true })).toEqual([
      expect.stringMatching(/^--sso: @strutvane\/sso isn't available yet/),
    ])
    expect(availabilityProblems({ features: ['billing', 'nope'] })).toEqual([
      expect.stringMatching(/^--features billing,nope: @strutvane\/billing isn't available yet/),
    ])
    expect(availabilityProblems({ sso: true, previewCatalogue: true })).toEqual([])
  })

  it('a hidden question still takes a flag that needs no unreleased package', () => {
    expect(parseCommandLine(['acme', '--no-agents']).answers.agents).toBe(false)
    expect(parseCommandLine(['acme', '--cache-store', 'database']).answers.cache).toBe('database')
    expect(parseCommandLine(['acme', '--no-sso']).answers.sso).toBe(false)
  })

  it('keeps the released defaults: activity history with teams, AI assistants with agent-tools', () => {
    // Both packages are published since 2026-12-29, so their defaults are no longer settled away.
    const settled = settleAnswers({ name: 'acme', teams: true })
    expect(settled.activityLog).toBeUndefined()
    const options = resolveOptions(settled, '/code')
    expect(options.activityLog).toBe(true) // "yes with teams"
    expect(options.agents).toBe(true)
    const paths = renderProject(options).map((f) => f.path)
    expect(paths).toContain('AGENTS.md')
    const dependencies = JSON.parse(
      renderProject(options).find((f) => f.path === 'package.json')?.content ?? '{}',
    ).dependencies
    expect(dependencies).toHaveProperty('@strutvane/agent-tools', '^0.1.0')
    expect(dependencies).toHaveProperty('@strutvane/activity-log', '^0.1.0')
    // --no-agents still writes no agent-tools dependency.
    const without = resolveOptions(settleAnswers({ name: 'acme', agents: false }), '/code')
    expect(
      JSON.parse(renderProject(without).find((f) => f.path === 'package.json')?.content ?? '{}')
        .dependencies,
    ).not.toHaveProperty('@strutvane/agent-tools')
    // A preview keeps the defaults (and their packages).
    expect(
      settleAnswers({ name: 'acme', teams: true, previewCatalogue: true }).activityLog,
    ).toBeUndefined()
    // A list keeps what can be installed: social-login is published (#14).
    expect(settleAnswers({ social: ['google'] }).social).toEqual(['google'])
  })

  it('reports why packages are unavailable, and checks catalogue ids', () => {
    expect(unavailableReason(['@strutvane/framework', '@strutvane/ui'], {})).toBeUndefined()
    expect(unavailableReason(['@strutvane/realtime'], {})).toMatch(/realtime isn't available yet/)
    expect(isOfferedFeature('billing')).toBe(false)
    expect(isOfferedFeature('billing', { previewCatalogue: true })).toBe(true)
  })
})

describe('CORS is not generated (skeleton INSTALLER.md §4)', () => {
  // CORS is off by default (blueprint §5.2) and v2 configures it in bootstrap/app.ts middleware,
  // so the old process.env-reading config/cors.ts and its CORS_ORIGINS key are gone.
  it('writes no config/cors.ts and no CORS_ORIGINS key', () => {
    const project = renderProject(resolveOptions({ name: 'acme' }, '/code'))
    expect(project.map((f) => f.path)).not.toContain('config/cors.ts')
    for (const name of ['.env', '.env.example'])
      expect(project.find((f) => f.path === name)?.content).not.toMatch(/CORS_ORIGINS/)
  })
})

describe('--help and unreleased packages', () => {
  it('shows only released choices in each flag, and lists the waiting flags apart', () => {
    const help = helpText('0.0.0')
    expect(help).toMatch(/--testing vitest\|none /)
    expect(help).toMatch(
      /Not available yet \(refused with their plan; --preview-catalogue lets you try the ones that wait for a package\):/,
    )
    const waiting = help.slice(help.indexOf('Not available yet'))
    for (const flag of ['--testing vitest-playwright', '--sso']) {
      expect(waiting).toContain(flag)
    }
    // Question 22 and Redis are released now (#14), so they are not listed as waiting.
    expect(waiting).not.toContain('--features <id>')
    expect(waiting).not.toContain('--cache-store redis')
  })
})

describe('G-10: the --features default in --help is what the installer really installs', () => {
  it('shows [none] when no default feature is installed, and resolves to none', () => {
    // 0.3.0 printed `--features <ids>|none ... [log-viewer]` and installed nothing: the default
    // log-viewer was not published for that framework, so resolveFeatures dropped it quietly.
    // Since 2026-12-13 nothing is pre-selected (log-viewer 0.1.0 is published for 0.5).
    const line = helpText('0.0.0')
      .split('\n')
      .find((text) => text.includes('--features <ids>|none'))
    const installed = resolveOptions({ name: 'demo' }, '/code')
    const shown = installed.features.length === 0 ? 'none' : installed.features.join(',')
    expect(line).toBeDefined()
    expect(line?.trimEnd().endsWith(`[${shown}]`)).toBe(true)
    expect(line).not.toContain('[log-viewer]')
  })
})
