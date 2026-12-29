/**
 * Acceptance G-07 (0.3.0): the installer recorded `"cache": "database"` and wrote `CACHE_STORE=file`
 * with no `QUEUE_CONNECTION`. Now the "database" answer means the database cache store and queue,
 * so the migrate step writes their table migrations (`node strut cache:table`, `queue:table`)
 * before `migrate --seed`, and skips a command whose migration is already there (the framework's
 * commands refuse a second copy, so a retry or a fresh clone's setup must not run them again).
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { type Answers, resolveOptions } from '../src/options.ts'
import type { CommandResult, CommandSpec } from '../src/spawn.ts'
import { migrateStep } from '../src/steps/migrate.ts'
import type { StepContext } from '../src/steps/types.ts'
import { tempFolder } from './helpers/fakes.ts'

/** A context with only what the migrate step reads, and a spawner that records each call. */
function context(
  answers: Answers,
  exitCodes: Readonly<Record<string, number>> = {},
): { context: StepContext; calls: string[] } {
  const directory = tempFolder('cs-migrate-')
  const calls: string[] = []
  const spawn = async (spec: CommandSpec): Promise<CommandResult> => {
    const command = spec.args[1] ?? ''
    calls.push(command)
    return { code: exitCodes[command] ?? 0, output: '', notFound: false }
  }
  const partial: Partial<StepContext> = {
    directory,
    options: resolveOptions(
      // agents: false: no @strutvane/agent-tools add (AI assistants is on by default).
      { name: 'acme', docker: false, database: 'sqlite', agents: false, ...answers },
      '/code',
    ),
    spawn,
    execPath: process.execPath,
    logFile: join(directory, 'setup.log'),
    generatePassword: () => 'Abcd-Efgh-Jkmn-Pqrs', // trufflehog:ignore
    typedAdminPassword: undefined,
  }
  return { context: partial as StepContext, calls }
}

describe('migrate step: the table migrations the cache answer needs (G-07)', () => {
  it('"database": auth:migration, then cache:table and queue:table, then migrate --seed', async () => {
    const { context: ctx, calls } = context({ cache: 'database' })
    expect((await migrateStep.run(ctx)).status).toBe('done')
    expect(calls).toEqual(['auth:migration', 'cache:table', 'queue:table', 'migrate'])
  })

  it('skips a table command whose migration is already in database/migrations (retry, fresh clone)', async () => {
    const { context: ctx, calls } = context({ cache: 'database', auth: 'none' })
    const folder = join(ctx.directory, 'database', 'migrations')
    mkdirSync(folder, { recursive: true })
    writeFileSync(join(folder, '2026_12_06_101010_create_cache_tables.ts'), '')
    expect((await migrateStep.run(ctx)).status).toBe('done')
    expect(calls).toEqual(['queue:table', 'migrate'])
    writeFileSync(join(folder, '2026_12_06_101011_create_queue_tables.ts'), '')
    calls.length = 0
    expect((await migrateStep.run(ctx)).status).toBe('done')
    expect(calls).toEqual(['migrate'])
  })

  it('a failing table command stops the step before migrate, naming the command', async () => {
    const { context: ctx, calls } = context(
      { cache: 'database', auth: 'none' },
      { 'queue:table': 1 },
    )
    const outcome = await migrateStep.run(ctx)
    expect(outcome.status).toBe('failed')
    expect(outcome.status === 'failed' ? outcome.failure.message : '').toContain(
      'node strut queue:table failed',
    )
    expect(calls).toEqual(['cache:table', 'queue:table'])
  })
})
