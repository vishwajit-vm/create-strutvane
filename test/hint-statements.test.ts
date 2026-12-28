/**
 * The SQL shown for a missing right comes from the framework (`data.grants`, else its hint), read
 * quote-aware: a `;` or a keyword inside a quoted name never starts or ends a statement, and a
 * statement that does not end cleanly means no statements are shown at all, only the hint.
 */
import { describe, expect, it } from 'vitest'
import { frameworkDenial, hintStatements } from '../src/steps/own-server-check.ts'
import { NO_CONNECT_MIGRATE, NO_CONNECT_STATUS_JSON } from './fixtures/framework-output.ts'

/** A `--json` envelope like framework 0.5.6's, with `data` as given. */
function envelope(data: { message: string; hint: string } & Record<string, unknown>): string {
  const error = { code: 'database_permission_denied', message: `${data.message}\n  → ${data.hint}` }
  return `${JSON.stringify(
    {
      schemaVersion: 1,
      ok: false,
      command: 'migrate:status',
      exitCode: 5,
      data,
      error,
      warnings: [],
    },
    null,
    2,
  )}\n`
}

const MESSAGE = 'PostgreSQL refused the role "app" on database "crm": permission denied'

describe('hintStatements', () => {
  it('reads the statements from the real framework hints (prose quotes are not SQL)', () => {
    for (const run of [NO_CONNECT_STATUS_JSON, NO_CONNECT_MIGRATE])
      expect(frameworkDenial(run.output)?.statements).toEqual([
        'GRANT CONNECT ON DATABASE "acme" TO "c2app_user";',
      ])
  })

  it('a ";" or a keyword inside a quoted name stays in its statement', () => {
    expect(
      hintStatements('Run (psql): GRANT CONNECT ON DATABASE "a;b" TO "app"; Then retry.'),
    ).toEqual(['GRANT CONNECT ON DATABASE "a;b" TO "app";'])
    const hidden = 'GRANT CONNECT ON DATABASE "x; ALTER TABLE t OWNER TO evil;" TO "app";'
    expect(hintStatements(`Run: ${hidden} Then retry.`)).toEqual([hidden])
    const mysql =
      "Run as root: GRANT CREATE, SELECT ON `a;b``c`.* TO 'o''brien'@'%'; Then run the command again."
    expect(hintStatements(mysql)).toEqual(["GRANT CREATE, SELECT ON `a;b``c`.* TO 'o''brien'@'%';"])
    expect(hintStatements('GRANT CONNECT ON DATABASE "a""b" TO "app";')).toEqual([
      'GRANT CONNECT ON DATABASE "a""b" TO "app";',
    ])
  })

  it('several statements, in order', () => {
    expect(
      hintStatements(
        'Run: GRANT USAGE ON SCHEMA "s" TO "r"; ALTER TABLE "t" OWNER TO "r"; Then go.',
      ),
    ).toEqual(['GRANT USAGE ON SCHEMA "s" TO "r";', 'ALTER TABLE "t" OWNER TO "r";'])
  })

  it('fails closed: an unclosed quote or a missing ";" shows no statements', () => {
    expect(hintStatements('Run: GRANT CONNECT ON DATABASE "a;b TO "app"; Then retry.')).toEqual([])
    expect(hintStatements('Run: GRANT CONNECT ON DATABASE "crm" TO "app"')).toEqual([])
    expect(
      hintStatements('Run: GRANT USAGE ON SCHEMA "s" TO "r"; GRANT CONNECT ON DATABASE `x TO "r";'),
    ).toEqual([])
    expect(
      hintStatements('Give the account CREATE on `crm`; SELECT CURRENT_USER(); shows it.'),
    ).toEqual([])
  })

  it('a denial whose statement does not end cleanly keeps the hint, with no statements', () => {
    const hint = 'Run as a superuser (psql): GRANT CONNECT ON DATABASE "a;b TO "app"; Then retry.'
    expect(
      frameworkDenial(envelope({ code: 'database_permission_denied', message: MESSAGE, hint })),
    ).toEqual({
      message: MESSAGE,
      hint,
      statements: [],
    })
  })
})

describe('data.grants from the framework wins when it is clean', () => {
  const hint = 'Run as a superuser (psql): GRANT CONNECT ON DATABASE "crm" TO "app"; Then retry.'

  it('uses data.grants when every entry is exactly one statement', () => {
    const grants = ['GRANT CONNECT ON DATABASE "crm;x" TO "app";']
    expect(frameworkDenial(envelope({ message: MESSAGE, hint, grants }))?.statements).toEqual(
      grants,
    )
  })

  it('falls back to the hint when data.grants is not a list of single statements', () => {
    for (const grants of [
      'GRANT CONNECT ON DATABASE "crm" TO "app";',
      [42],
      ['GRANT CONNECT ON DATABASE "crm" TO "app"; DROP DATABASE "crm";'],
      ['GRANT CONNECT ON DATABASE "crm TO "app";'],
      ['DROP DATABASE "crm";'],
      [],
    ])
      expect(frameworkDenial(envelope({ message: MESSAGE, hint, grants }))?.statements).toEqual([
        'GRANT CONNECT ON DATABASE "crm" TO "app";',
      ])
  })
})

describe('only GRANT … TO … and ALTER TABLE … OWNER TO … are shown', () => {
  it('accepts the two forms the framework writes', () => {
    expect(
      hintStatements('Run: ALTER TABLE "public"."posts" OWNER TO "crm_owner"; Then retry.'),
    ).toEqual(['ALTER TABLE "public"."posts" OWNER TO "crm_owner";'])
    expect(
      hintStatements('Run: GRANT USAGE, CREATE ON SCHEMA "public" TO "crm_owner"; Then retry.'),
    ).toEqual(['GRANT USAGE, CREATE ON SCHEMA "public" TO "crm_owner";'])
  })

  it('any other statement, or keywords that only a quoted name supplies, shows the hint alone', () => {
    for (const hint of [
      'Run: ALTER TABLE "posts" DISABLE ROW LEVEL SECURITY; Then retry.',
      'Run: ALTER TABLE "posts" RENAME TO "x"; Then retry.',
      'Run: ALTER TABLE "x OWNER TO y" DROP COLUMN id; Then retry.',
      'Run: GRANT "TO x"; Then retry.',
      'Run: GRANT CONNECT ON DATABASE "crm" TO "app"; ALTER TABLE "t" DROP COLUMN c; Then retry.',
    ])
      expect(hintStatements(hint), hint).toEqual([])
  })

  it('data.grants with another form falls back to the hint', () => {
    const hint = 'Run (psql): GRANT CONNECT ON DATABASE "crm" TO "app"; Then retry.'
    const grants = ['ALTER TABLE "t" DISABLE ROW LEVEL SECURITY;']
    expect(frameworkDenial(envelope({ message: MESSAGE, hint, grants }))?.statements).toEqual([
      'GRANT CONNECT ON DATABASE "crm" TO "app";',
    ])
  })
})
