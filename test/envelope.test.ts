/**
 * The framework's `--json` envelope is read field by field: the last envelope-shaped block wins,
 * `ok` must be a boolean, `error` counts only when `ok` is `false`, and each error field is kept
 * only when it is a string. A malformed envelope never crashes the failure path and never reads
 * as "no error".
 */
import { describe, expect, it } from 'vitest'
import { commandFailure } from '../src/steps/command-failure.ts'
import { frameworkDenial, readEnvelope } from '../src/steps/own-server-check.ts'
import { ENV_INVALID_STATUS_JSON, NO_CONNECT_STATUS_JSON } from './fixtures/framework-output.ts'

const block = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`

describe('readEnvelope', () => {
  it('keeps the real envelopes as they are', () => {
    expect(readEnvelope(ENV_INVALID_STATUS_JSON.output)).toMatchObject({
      ok: false,
      exitCode: 3,
      error: { code: 'env_invalid' },
    })
  })

  it('needs a boolean ok', () => {
    expect(readEnvelope(block({ ok: 'false', error: { code: 'x' } }))).toBeUndefined()
    expect(readEnvelope(block({ error: { code: 'x' } }))).toBeUndefined()
    expect(readEnvelope(block([1, 2]))).toBeUndefined()
  })

  it('reads error only when ok is false', () => {
    expect(readEnvelope(block({ ok: true, error: { code: 'x', message: 'y' } }))).toEqual({
      ok: true,
    })
    expect(readEnvelope(block({ ok: false }))).toEqual({ ok: false })
  })

  it('an error that is not an object is a failure naming nothing, never "no error"', () => {
    for (const error of [null, 'boom', 42, ['x'], true])
      expect(readEnvelope(block({ ok: false, exitCode: 1, error }))).toEqual({
        ok: false,
        exitCode: 1,
        error: {},
      })
  })

  it('keeps only string fields of error, and a numeric exitCode', () => {
    expect(
      readEnvelope(
        block({
          ok: false,
          exitCode: '5',
          error: { code: 5, message: { text: 'x' }, hint: 'fix it', issues: [{ message: 'm' }] },
        }),
      ),
    ).toEqual({ ok: false, error: { hint: 'fix it', issues: [{ message: 'm' }] } })
  })

  it('prefers the last envelope-shaped block', () => {
    const early = block({ ok: true, data: { note: 'printed while booting' } })
    const last = block({ ok: false, exitCode: 3, error: { code: 'env_invalid', message: 'bad' } })
    expect(readEnvelope(`${early}some log line\n${last}`)).toMatchObject({
      ok: false,
      error: { code: 'env_invalid' },
    })
    // A later block that is not an envelope does not hide the real one.
    expect(readEnvelope(`${last}{\n  "not": "an envelope"\n}\n{\nbroken\n}\n`)).toMatchObject({
      error: { code: 'env_invalid' },
    })
  })
})

describe('a malformed envelope never crashes the failure path', () => {
  it('commandFailure with odd error shapes', () => {
    for (const error of [null, 'x', { code: 1, message: 2, hint: 3, issues: 'nope' }]) {
      const output = block({ ok: false, exitCode: 1, error })
      expect(() => commandFailure(output, 1)).not.toThrow()
      expect(commandFailure(output, 1).cause).toBe('other')
    }
    const issues = block({
      ok: false,
      exitCode: 3,
      error: {
        code: 'env_invalid',
        message: 'bad env',
        issues: [
          null,
          'x',
          { message: 'APP_KEY missing', path: [{}] },
          { message: 'm', path: ['A', 0] },
        ],
      },
    })
    expect(commandFailure(issues, 3)).toMatchObject({
      cause: 'project',
      message: 'bad env; APP_KEY missing; A.0: m',
    })
  })

  it('frameworkDenial with a malformed error is not a denial', () => {
    expect(frameworkDenial(block({ ok: false, exitCode: 5, error: null }))).toBeUndefined()
    expect(
      frameworkDenial(
        block({ ok: false, error: { code: 'database_permission_denied', message: 7 } }),
      ),
    ).toBeUndefined()
    expect(frameworkDenial(NO_CONNECT_STATUS_JSON.output)?.statements).toHaveLength(1)
  })
})
