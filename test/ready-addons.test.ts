/**
 * Acceptance N-06 (2026-12-13): picked catalogue add-ons were only npm-installed, and the "Ready"
 * box printed one "Finish: node strut add <package>" line each (also for a package without an
 * installer, and again on every `npm run setup`). Now the migrate step runs every add-on's
 * installer itself, the same `node strut add <package> --yes` a developer would type, before
 * anything boots the app or migrates; the box only reports what was installed. D-12: the social
 * login providers picked in the installer reach the add-on's installer (`--providers`).
 *
 * @module
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { addOnInstalls } from '../src/add-ons.ts'
import { readyLines } from '../src/finish.ts'
import { type Answers, resolveOptions } from '../src/options.ts'
import type { CommandResult, CommandSpec } from '../src/spawn.ts'
import { migrateStep } from '../src/steps/migrate.ts'
import type { StepContext } from '../src/steps/types.ts'
import { renderProject } from '../src/templates/project.ts'
import { tempFolder } from './helpers/fakes.ts'

const FOLDERS: string[] = []
afterAll(() => {
  for (const path of FOLDERS) rmSync(path, { recursive: true, force: true })
})

const options = (answers: Answers) =>
  resolveOptions(
    {
      name: 'acme',
      auth: 'email',
      database: 'sqlite',
      docker: false,
      adminEmail: 'a@acme.test',
      // AI assistants (on by default) brings @strutvane/agent-tools since its 0.1.0; these tests
      // name their add-ons themselves.
      agents: false,
      ...answers,
    },
    '/code',
  )

/** An app with its `.env` written (the "Ready" box reads it). */
function app(answers: Answers) {
  const cwd = tempFolder('ready-addons-')
  FOLDERS.push(cwd)
  const resolved = resolveOptions(
    {
      name: 'acme',
      auth: 'email',
      database: 'sqlite',
      docker: false,
      adminEmail: 'a@acme.test',
      // AI assistants (on by default) brings @strutvane/agent-tools since its 0.1.0; these tests
      // name their add-ons themselves.
      agents: false,
      ...answers,
    },
    cwd,
  )
  mkdirSync(resolved.directory, { recursive: true })
  const env = renderProject(resolved).find((file) => file.path === '.env')?.content ?? ''
  writeFileSync(join(resolved.directory, '.env'), env)
  return resolved
}

/** A migrate-step context whose spawner records each `strut.js` call (args after strut.js). */
function migrateContext(answers: Answers, failing?: string) {
  const directory = tempFolder('addons-migrate-')
  FOLDERS.push(directory)
  const calls: string[][] = []
  const spawn = async (spec: CommandSpec): Promise<CommandResult> => {
    const args = spec.args.slice(1)
    calls.push(args)
    const fails = failing !== undefined && args.includes(failing)
    return { code: fails ? 1 : 0, output: fails ? 'boom' : '', notFound: false }
  }
  const partial: Partial<StepContext> = {
    directory,
    options: options(answers),
    spawn,
    execPath: process.execPath,
    logFile: join(directory, 'setup.log'),
    generatePassword: () => 'Abcd-Efgh-Jkmn-Pqrs', // trufflehog:ignore
    typedAdminPassword: undefined,
  }
  return { context: partial as StepContext, calls }
}

describe('addOnInstalls: the add-ons setup installs', () => {
  it('lists picked catalogue add-ons, sorted, never the core train', () => {
    expect(addOnInstalls(options({ features: ['redis', 'health'] })).map((a) => a.name)).toEqual([
      '@strutvane/health',
      '@strutvane/redis',
    ])
    expect(addOnInstalls(options({ features: [] }))).toEqual([])
  })

  it('hands the picked social providers to the social login installer (D-12)', () => {
    const social = addOnInstalls(options({ social: ['github', 'google'] })).find(
      (a) => a.name === '@strutvane/social-login',
    )
    expect(social?.flags).toEqual(['--providers', 'github,google'])
    expect(addOnInstalls(options({ features: ['health'] }))[0]?.flags).toEqual([])
  })
})

describe('the migrate step installs every picked add-on (N-06)', () => {
  it('runs node strut add <package> --yes for each, before auth:migration and migrate', async () => {
    const { context, calls } = migrateContext({ features: ['health'], social: ['github'] })
    const outcome = await migrateStep.run(context)
    expect(outcome.status).toBe('done')
    expect(calls.slice(0, 2)).toEqual([
      ['add', '@strutvane/health', '--yes'],
      ['add', '@strutvane/social-login', '--yes', '--providers', 'github'],
    ])
    expect(calls.slice(2).map((args) => args[0])).toEqual([
      'auth:migration',
      'cache:table',
      'queue:table',
      'migrate',
    ])
    expect(outcome.status === 'done' ? outcome.message : '').toMatch(
      /^Add-ons installed \(@strutvane\/health, @strutvane\/social-login\); /,
    )
  })

  it('is safe to repeat: a retry or a resumed setup runs the same installers again', async () => {
    const { context, calls } = migrateContext({ features: ['health'] })
    await migrateStep.run(context)
    await migrateStep.run(context)
    expect(calls.filter((args) => args[0] === 'add')).toHaveLength(2)
  })

  it('a failing installer stops the step with the package, the evidence and the log', async () => {
    const { context, calls } = migrateContext(
      { features: ['health', 'redis'] },
      '@strutvane/health',
    )
    const outcome = await migrateStep.run(context)
    expect(outcome.status).toBe('failed')
    if (outcome.status !== 'failed') return
    expect(outcome.failure.message).toContain('node strut add @strutvane/health failed')
    expect(outcome.failure.hint).toContain('npm run setup')
    expect(outcome.failure.hint).toContain(context.logFile)
    expect(outcome.failure.details).toEqual(['boom'])
    // Nothing after the failure runs: no migration against a half-installed add-on.
    expect(calls.map((args) => args[0])).toEqual(['add'])
  })

  it('runs no add command when nothing is picked', async () => {
    const { context, calls } = migrateContext({ features: [] })
    await migrateStep.run(context)
    expect(calls.some((args) => args[0] === 'add')).toBe(false)
  })
})

describe('the Ready box reports add-ons instead of a to-do list', () => {
  it('prints no "Finish:" line, ever', () => {
    for (const features of [[], ['health'], ['redis', 'health', 'import-export']]) {
      const lines = readyLines(app({ features }), [])
      expect(lines.filter((line) => line.startsWith('Finish:'))).toEqual([])
    }
  })

  it('names the installed add-ons on one line', () => {
    const lines = readyLines(app({ features: ['redis', 'health'] }), [])
    expect(lines).toContain('Add-ons      @strutvane/health, @strutvane/redis (installed by setup)')
    expect(readyLines(app({ features: [] }), []).some((l) => l.startsWith('Add-ons'))).toBe(false)
  })

  it('says the cache stayed file when Redis did not answer, and how to switch (D-11, #60)', () => {
    const local = readyLines(app({ cache: 'redis' }), []).find((l) => l.startsWith('Cache'))
    expect(local).toContain('CACHE_STORE=redis')
    expect(local).toContain('start a Redis server')
  })
})
