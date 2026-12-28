/**
 * Text from programs setup runs reaches the terminal only after `printable` (src/printable.ts):
 * escape sequences, control and bidi characters are removed, and one-line fields stay on one
 * line, so that output cannot rewrite or reorder what the user reads.
 */
import { describe, expect, it } from 'vitest'
import { main } from '../src/main.ts'
import { printable, printableLine } from '../src/printable.ts'
import { lastLines } from '../src/spawn.ts'
import { failed } from '../src/steps/types.ts'
import { NO_CONNECT_STATUS_JSON } from './fixtures/framework-output.ts'
import { fakeEnvironment, tempFolder } from './helpers/fakes.ts'
import { fakePrograms, type ProgramOverrides } from './helpers/programs.ts'

// biome-ignore lint/suspicious/noControlCharactersInRegex: checking for control characters
const UNSAFE = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/

const DB_PASSWORD = 'Own-Pass-5507' // trufflehog:ignore (fake test password)
const ownPostgres = [
  'acme',
  '--yes',
  '--no-docker',
  '--no-git',
  '--db',
  'postgres',
  '--db-user',
  'postgres',
]

async function run(argv: string[], overrides: ProgramOverrides) {
  const cwd = tempFolder()
  const world = fakePrograms(overrides)
  const session = fakeEnvironment({
    cwd,
    argv,
    spawn: world.spawn,
    env: { STRUT_DB_PASSWORD: DB_PASSWORD },
  })
  const code = await main(session.environment)
  return { code, output: session.output }
}

describe('printable', () => {
  it('drops colour, cursor and OSC sequences, keeping the text', () => {
    expect(printable('\u001b[31merror\u001b[39m x')).toBe('error x')
    expect(printable('a\u001b[2Jb\u001b[Hc')).toBe('abc')
    expect(printable('see \u001b]8;;https://x.test\u0007link\u001b]8;;\u0007 now')).toBe(
      'see link now',
    )
    expect(printable('title\u001b]0;fake\u001b\\ ok')).toBe('title ok')
    expect(printable('a\u009b31mb')).toBe('a31mb')
  })

  it('drops C0/C1 controls and bidi controls, keeping tab and line feed', () => {
    expect(printable('a\rb\u0000c\u0007d\u007fe\u0085f')).toBe('abcdef')
    expect(printable('evil\u202egnp.exe and \u2066x\u2069')).toBe('evilgnp.exe and x')
    expect(printable('a\tb\nc')).toBe('a\tb\nc')
    expect(printable('one\r\ntwo')).toBe('one\ntwo')
  })

  it('drops the bidi marks U+061C, U+200E, U+200F; separators U+2028/U+2029 are line breaks', () => {
    expect(printable('a\u061cb\u200ec\u200fd')).toBe('abcd')
    expect(printable('a\u2028b\u2029c')).toBe('abc')
    expect(printableLine('a\u2028b\u2029c')).toBe('a b c')
  })

  it('printableLine collapses line breaks into one space', () => {
    expect(printableLine('first\n  second\r\nthird')).toBe('first second third')
    expect(printableLine('a\u2028b')).toBe('a b')
  })
})

describe('everything a failed step prints is printable', () => {
  it('failed() cleans message, hint and every line of details', () => {
    const outcome = failed(
      'command-failed',
      'bad \u001b[2Jthing\nDone. Setup complete',
      'fix \u202eit',
      ['line\u001b[1A one', 'two\rthree'],
    )
    expect(outcome.status).toBe('failed')
    if (outcome.status !== 'failed') return
    const { message, hint, details } = outcome.failure
    expect(message).toBe('bad thing Done. Setup complete')
    expect(hint).toBe('fix it')
    expect(details).toEqual(['line one', 'twothree'])
    for (const text of [message, hint, ...(details ?? [])]) expect(text).not.toMatch(UNSAFE)
  })

  it('lastLines (the raw fallback) cleans each line and drops lines left empty', () => {
    expect(lastLines('ok\n\u001b[2J\nfaked\rreal\n\u001b[32mgreen\u001b[39m\n', 5)).toEqual([
      'ok',
      'fakedreal',
      'green',
    ])
  })

  it('a framework message with escapes, from --json, prints clean (database step)', async () => {
    const output = NO_CONNECT_STATUS_JSON.output.replaceAll(
      'refused the role',
      'refused the role \\u001b]0;owned\\u0007\\u001b[2J\\u202e',
    )
    const result = await run(ownPostgres, {
      strut: (spec) =>
        spec.args.includes('migrate:status')
          ? { code: NO_CONNECT_STATUS_JSON.code, output }
          : undefined,
    })
    expect(result.code).toBe(2)
    expect(result.output()).toContain('refused the role')
    expect(result.output()).not.toMatch(UNSAFE)
  })

  it('a migrate failure with escapes in the raw output prints clean (migrate step)', async () => {
    const result = await run(ownPostgres, {
      strut: (spec) =>
        spec.args.includes('migrate') && !spec.args.includes('migrate:status')
          ? { code: 1, output: 'something\u001b[2J broke\r\nDone \u202ereally\n' }
          : undefined,
    })
    expect(result.code).toBe(2)
    expect(result.output()).toContain('something broke')
    expect(result.output()).not.toMatch(UNSAFE)
  })
})
