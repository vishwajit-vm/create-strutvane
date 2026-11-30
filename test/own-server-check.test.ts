/**
 * Reading the framework's `migrate:status --json` answer for your own server, and the SQL that
 * creates a missing database. The server messages below are the real ones (MySQL 8.4 and
 * PostgreSQL 18 through `@strutvane/framework` v2/app-runtime, 2026-11-27).
 */
import { describe, expect, it } from 'vitest'
import {
  connectionProblem,
  createDatabaseSql,
  readEnvelope,
} from '../src/steps/own-server-check.ts'
import { statusEnvelope } from './helpers/programs.ts'

const failure = (message: string): string => statusEnvelope({ error: message }).output

describe('readEnvelope', () => {
  it('finds the envelope among other output (stderr comes first on a crash)', () => {
    expect(readEnvelope(`warning: something\n${statusEnvelope().output}`)).toMatchObject({
      ok: true,
      exitCode: 0,
    })
    expect(readEnvelope(failure("Unknown database 'acme'"))?.error?.code).toBe('internal_error')
  })

  it('is undefined for output without an envelope, with a broken one, or a JSON value that is not one', () => {
    expect(readEnvelope('Error: Cannot find module')).toBeUndefined()
    expect(readEnvelope('{\n  "ok": tru\n}\n')).toBeUndefined()
    expect(readEnvelope('{\n  "schemaVersion": 1\n}\n')).toBeUndefined()
    expect(readEnvelope('{\n  "ok": true')).toBeUndefined()
  })
})

describe('connectionProblem', () => {
  it('MySQL: an unknown database, or a login with no rights on it, is a missing database', () => {
    expect(connectionProblem(failure("Unknown database 'acme'"))).toEqual({
      kind: 'database-missing',
    })
    expect(
      connectionProblem(failure("Access denied for user 'lim'@'%' to database 'acme'")),
    ).toEqual({ kind: 'database-missing', account: "'lim'@'%'" })
  })

  it('PostgreSQL: a missing database', () => {
    expect(connectionProblem(failure('database "acme" does not exist'))).toEqual({
      kind: 'database-missing',
    })
  })

  it('a refused login (MySQL, PostgreSQL password and pg_hba.conf)', () => {
    for (const message of [
      "Access denied for user 'root'@'172.17.0.1' (using password: YES)",
      'password authentication failed for user "postgres"',
      'no pg_hba.conf entry for host "10.0.0.2", user "app", database "acme"',
    ])
      expect(connectionProblem(failure(message)), message).toEqual({ kind: 'login-refused' })
  })

  it('anything else keeps the framework message (without its "Unexpected error" prefix)', () => {
    expect(connectionProblem(failure('connect ETIMEDOUT 10.0.0.9:3306'))).toEqual({
      kind: 'other',
      detail: 'connect ETIMEDOUT 10.0.0.9:3306',
    })
    expect(connectionProblem('node: bad option: --json\n')).toEqual({
      kind: 'other',
      detail: 'node: bad option: --json',
    })
  })
})

describe('createDatabaseSql', () => {
  it('MySQL as root: CREATE DATABASE IF NOT EXISTS for each database, no GRANT, duplicates and blanks dropped', () => {
    expect(createDatabaseSql('mysql', ['acme', 'acme_test', 'acme', ''], 'root')).toEqual([
      'CREATE DATABASE IF NOT EXISTS `acme` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;',
      'CREATE DATABASE IF NOT EXISTS `acme_test` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;',
    ])
  })

  it("MySQL as another login: a GRANT to the account the server named, else 'user'@'%'", () => {
    expect(createDatabaseSql('mysql', ['acme'], 'lim', "'lim'@'localhost'")).toEqual([
      "CREATE DATABASE IF NOT EXISTS `acme` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; GRANT ALL PRIVILEGES ON `acme`.* TO 'lim'@'localhost';",
    ])
    expect(createDatabaseSql('mysql', ['acme'], 'lim')[0]).toMatch(/TO 'lim'@'%';$/)
  })

  it('PostgreSQL: CREATE DATABASE, owned by the login unless it is postgres', () => {
    expect(createDatabaseSql('postgres', ['acme', 'acme_test'], 'postgres')).toEqual([
      'CREATE DATABASE "acme";',
      'CREATE DATABASE "acme_test";',
    ])
    expect(createDatabaseSql('postgres', ['acme'], 'shop')).toEqual([
      'CREATE DATABASE "acme" OWNER "shop";',
    ])
  })

  it('quotes every name, so a strange one can never end the statement', () => {
    expect(createDatabaseSql('mysql', ['a`b'], "o'k")[0]).toBe(
      "CREATE DATABASE IF NOT EXISTS `a``b` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; GRANT ALL PRIVILEGES ON `a``b`.* TO 'o''k'@'%';",
    )
    expect(createDatabaseSql('postgres', ['a"b'], 'x"y')[0]).toBe(
      'CREATE DATABASE "a""b" OWNER "x""y";',
    )
  })
})
