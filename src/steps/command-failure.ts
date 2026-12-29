/**
 * What a failed `node strut` command (`migrate --seed`, `migrate:status --json`) really said, so
 * setup names the cause the framework gave instead of guessing from the exit code alone.
 *
 * Why: setup used to read exit code 3 as "the database could not be reached". In the framework 3
 * is `EXIT.VALIDATION`: the app's own files or settings (an invalid `.env`, a migration the
 * replay refuses, a `BootError`), so a broken migration was reported as an unreachable database.
 * What `@strutvane/framework` 0.5.6 really does (captured from a generated app on PostgreSQL 17,
 * 2026-12-20; fixtures in `test/fixtures/framework-output.ts`):
 *
 * | Cause | Exit | `--json` `error.code` | Human output |
 * |---|---|---|---|
 * | server down / unreachable | 1 | `internal_error` | `error Unexpected error: connect ECONNREFUSED …` |
 * | wrong user name or password | 1 | `internal_error` | `error Unexpected error: password authentication failed …` |
 * | invalid `.env` | 3 | `env_invalid` | `error Invalid environment …` + `  - KEY: …` + `hint: …` |
 * | a migration the replay refuses (`SchemaError`) | 3 | `replay_failed` | `error <file>: …` + `  → <hint>` |
 * | a migration the database refuses | 1 | `migration_failed` | `error <file>: …` + `  → <hint>` |
 * | a seeder that failed | 1 | `seeder_failed` | `error …` + `  → <hint>` |
 * | a login without rights | 5 | `database_permission_denied` | `error PostgreSQL refused the role …` + `  → <hint>` |
 *
 * MySQL 8.4 and MariaDB 11 (framework 0.5.7, captured 2026-12-23) take the same paths: exit 1 with
 * the driver's `connect ECONNREFUSED …` or `Access denied for user …`, exit 5
 * `database_permission_denied` for errno 1044/1142, exit 1 `migration_failed` for a statement the
 * server refuses.
 *
 * In Docker mode the command runs through `docker compose exec -T app …`, so the output can be
 * Docker's own instead of the framework's (Compose v5, captured 2026-12-23):
 *
 * | Cause | Exit | Output |
 * |---|---|---|
 * | the app container stopped, never started, or no such service | 1 | `service "app" is not running` |
 * | the Docker engine does not answer | 1 | `failed to connect to the docker API at …` (older: `Cannot connect to the Docker daemon …`, `error during connect: …`) |
 * | Compose refused its own input | 1 | `couldn't find env file: …`, `invalid project name "…": …` |
 * | the container has no such program | 126/127 | `OCI runtime exec failed: …` |
 *
 * Those are recognised only when the output carries no framework report at all (no `--json`
 * envelope, no hinted `error` line), and only by a whole line in Docker's exact shape: a
 * framework message that quotes Docker's words is still the framework's.
 *
 * So the code is read first (the `--json` envelope); the human output is read by its shape; an
 * unreachable server or a refused login is recognised only inside an unexpected error (the
 * driver's own words), and anything else is shown with the framework's own message and hint.
 *
 * @module
 */
import {
  frameworkDenial,
  LOGIN_REFUSED,
  PERMISSION_DENIED_CODE,
  readEnvelope,
} from './own-server-check.ts'

/** The framework's exit code for the app's own files or settings (`EXIT.VALIDATION`). */
export const EXIT_VALIDATION = 3

/** What a failed command means for the person running setup. */
export type FailureCause =
  /** The login lacks a right (`database_permission_denied`, exit 5): the GRANT is in the hint. */
  | 'permission-denied'
  /** The database server did not answer (refused, timed out, unknown host, shutting down). */
  | 'unreachable'
  /** The server answered but refused the user name or password. */
  | 'login-refused'
  /** The app's own files or settings (exit 3: `.env`, a migration file, config, boot). */
  | 'project'
  /** A migration or seeder that failed against the database (`migration_failed`, `seeder_failed`). */
  | 'failed-run'
  /** Docker mode: Compose said the app's service is not running (stopped, never started, or no such service). */
  | 'container-not-running'
  /** Docker mode: the docker CLI could not reach the Docker engine. */
  | 'docker-engine'
  /** Docker mode: Docker or Compose refused the command itself (env file, project name, exec). */
  | 'docker'
  /** Anything else: shown with the framework's own words. */
  | 'other'

/** A failed command, as the framework reported it. */
export interface CommandFailure {
  readonly cause: FailureCause
  /** The problem code, when the output says it (`--json`, or the denial's own shape). */
  readonly code?: string
  /** The framework's message (with its listed issues), or the output's last line when it gave none. */
  readonly message: string
  /** The framework's hint, when it gave one. */
  readonly hint?: string
  /**
   * The `.env` keys to check, as the framework named them (`data.keys` of
   * `database_unreachable` / `database_login_failed`, framework 0.5.8+; for example
   * "DB_HOST / DB_PORT"). Only from the `--json` envelope.
   */
  readonly keys?: string
}

/**
 * Framework 0.5.8+ gives a database that can't be reached and a refused login their own codes
 * (exit 5), so they are read by code first; older frameworks are still read by the driver's words.
 */
const CONNECTION_CAUSES: ReadonlyMap<string, FailureCause> = new Map([
  ['database_unreachable', 'unreachable'],
  ['database_login_failed', 'login-refused'],
])

/**
 * The same two failures in 0.5.8's human output, which carries no code: the catalog's message
 * shapes (`cli.error.database_unreachable`, its SQLite variant, `cli.error.database_login_failed`),
 * each followed by the catalog's hint.
 */
const HUMAN_CONNECTION: readonly { readonly cause: FailureCause; readonly shape: RegExp }[] = [
  {
    cause: 'unreachable',
    shape: /^Could not (?:reach the \S+ server at |open the SQLite database )/,
  },
  { cause: 'login-refused', shape: /^The \S+ server at \S+ refused the login for user "/ },
]

/** Problem codes of a run that failed against the database. */
const FAILED_RUN_CODES: ReadonlySet<string> = new Set([
  'migration_failed',
  'seeder_failed',
  // MySQL / MariaDB: a second run of a migration whose statement may or may not have taken effect.
  'migration_interrupted',
])

/**
 * A server that did not answer, in the driver's words: Node's socket errors, node-postgres'
 * "Connection terminated" and connect timeout, MySQL's "Can't connect" (2002/2003), and a
 * PostgreSQL server that is starting up or shutting down (57P01–57P03).
 */
const UNREACHABLE =
  /\b(?:ECONNREFUSED|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|ENOTFOUND|EAI_AGAIN|ECONNRESET)\b|Connection terminated|timeout expired|Can't connect to (?:local )?(?:MySQL|MariaDB)|getaddrinfo|\b57P0[1-3]\b|the database system is (?:starting up|shutting down)/i

/** The framework's text for an error it did not expect (`internal_error`). */
const UNEXPECTED = /^Unexpected error:\s*/

/** Terminal colour codes. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: matching the ESC of ANSI colour codes is the point
const ANSI = /\u001b\[[0-9;]*m/g

/**
 * Docker's own failures around `docker compose exec`, each a whole line in the exact words the
 * docker CLI prints (see the module table). Anchored at the line start and end, so a framework
 * message that merely quotes them never matches.
 */
const DOCKER_LINES: readonly { readonly cause: FailureCause; readonly line: RegExp }[] = [
  // Compose v5 says this for a stopped container, one never started, and an unknown service.
  // Older Compose 2 releases said "no such service: <name>" for the last (derived, not captured).
  {
    cause: 'container-not-running',
    line: /^(?:service "[^"\n]+" is not running|no such service: \S+)$/,
  },
  {
    cause: 'docker-engine',
    line: /^(?:failed to connect to the docker API at \S+|Cannot connect to the Docker daemon at \S+|error during connect: ).*$/,
  },
  {
    cause: 'docker',
    line: /^(?:couldn't find env file: |invalid project name "|OCI runtime exec failed: ).*$/,
  },
]

/**
 * Docker's own failure in `output`, when the output is nothing but Docker's: the framework's
 * report (an envelope, or a hinted `error` line) always wins.
 */
function dockerFailure(output: string, report: Report | undefined): CommandFailure | undefined {
  if (report?.code !== undefined || report?.hint !== undefined) return undefined
  const lines = output
    .replace(ANSI, '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '')
  for (const { cause, line: shape } of DOCKER_LINES) {
    const found = lines.findLast((line) => shape.test(line))
    if (found !== undefined) return { cause, message: found }
  }
  return undefined
}

/** The framework's report: code (when known), message and hint. */
interface Report {
  readonly code?: string
  /** `data.keys` of a connection failure (framework 0.5.8+). */
  readonly keys?: string
  readonly message: string
  readonly hint?: string
}

/** The report in a `--json` envelope: `data` holds message and hint apart for hinted errors. */
function envelopeReport(output: string): Report | undefined {
  const envelope = readEnvelope(output)
  if (envelope?.error === undefined) return undefined
  const { code, message = '', hint, issues } = envelope.error
  const data = envelope.data
  const field = (name: string): string | undefined => {
    const value: unknown =
      typeof data === 'object' && data !== null ? Reflect.get(data, name) : undefined
    return typeof value === 'string' && value !== '' ? value : undefined
  }
  const [joined = '', arrow] = message.split(/\n\s*→\s*/)
  const listed = Array.isArray(issues)
    ? issues
        .map((issue: unknown) => {
          const text: unknown =
            typeof issue === 'object' && issue !== null ? Reflect.get(issue, 'message') : undefined
          const path: unknown =
            typeof issue === 'object' && issue !== null ? Reflect.get(issue, 'path') : undefined
          const where =
            Array.isArray(path) &&
            path.length > 0 &&
            path.every((part) => typeof part === 'string' || typeof part === 'number')
              ? `${path.join('.')}: `
              : ''
          return typeof text === 'string' ? `${where}${text}` : ''
        })
        .filter((text) => text !== '')
    : []
  const fixedHint = field('hint') ?? arrow ?? hint
  const keys = code !== undefined && CONNECTION_CAUSES.has(code) ? field('keys') : undefined
  return {
    ...(code === undefined ? {} : { code }),
    ...(keys === undefined ? {} : { keys }),
    message: [field('message') ?? joined, ...listed].join('; '),
    ...(fixedHint === undefined ? {} : { hint: fixedHint }),
  }
}

/**
 * The report in the human output: `error <message>`, then the listed issues (`  - …`), then the
 * hint, as `  → <hint>` (hinted errors) or `hint: <hint>` (catalog errors).
 */
function humanReport(output: string): Report | undefined {
  const lines = output.replace(ANSI, '').split(/\r?\n/)
  const reports = lines.flatMap((line, index) =>
    /^error\s+\S/.test(line) ? [reportAt(lines, index)] : [],
  )
  // The framework prints its report last, and always with a hint (`→` or `hint:`); an app's own
  // code (a seeder, a migration) may print a line starting "error " earlier. So the last report
  // in the framework's shape wins, else the last "error" line.
  return reports.findLast((report) => report.hint !== undefined) ?? reports.at(-1)
}

/** The report whose `error …` line is `lines[start]`: its issues, then its hint. */
function reportAt(lines: readonly string[], start: number): Report {
  const message = [lines[start]?.replace(/^error\s+/, '') ?? '']
  let hint: string | undefined
  for (const line of lines.slice(start + 1)) {
    const issue = /^\s+-\s+(.+)$/.exec(line)?.[1]
    const fix = /^\s*(?:→|hint:)\s*(.+)$/.exec(line)?.[1]
    if (issue !== undefined) message.push(issue)
    else if (fix !== undefined) {
      hint = fix
      break
    } else break
  }
  return { message: message.join('; '), ...(hint === undefined ? {} : { hint }) }
}

/**
 * Read a failed command's output (stdout and stderr together) and its exit code.
 *
 * @example
 * commandFailure('error Unexpected error: connect ECONNREFUSED 127.0.0.1:5432\nhint: …', 1)
 * // { cause: 'unreachable', message: 'connect ECONNREFUSED 127.0.0.1:5432', hint: '…' }
 */
export function commandFailure(output: string, exitCode: number): CommandFailure {
  const denial = frameworkDenial(output)
  if (denial !== undefined)
    return {
      cause: 'permission-denied',
      code: PERMISSION_DENIED_CODE,
      message: denial.message,
      hint: denial.hint,
    }
  const report = envelopeReport(output) ?? humanReport(output)
  const docker = dockerFailure(output, report)
  if (docker !== undefined) return docker
  const lastLine =
    output
      .replace(ANSI, '')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line !== '')
      .at(-1) ?? ''
  const message = (report?.message ?? lastLine).replace(UNEXPECTED, '').trim()
  const base = {
    ...(report?.code === undefined ? {} : { code: report.code }),
    ...(report?.keys === undefined ? {} : { keys: report.keys }),
    message,
    ...(report?.hint === undefined ? {} : { hint: report.hint }),
  }
  // Framework 0.5.8+: the connection codes, or (human output) their catalog shapes with a hint.
  const connection =
    report?.code === undefined
      ? report?.hint === undefined
        ? undefined
        : HUMAN_CONNECTION.find(({ shape }) => shape.test(message))?.cause
      : CONNECTION_CAUSES.get(report.code)
  if (connection !== undefined) return { cause: connection, ...base }
  // The driver's own words only count where the framework did not explain the error itself: a
  // migration's message may quote a timeout, and that is still a failed migration.
  const unexplained =
    report === undefined || report.code === 'internal_error' || UNEXPECTED.test(report.message)
  if (unexplained && UNREACHABLE.test(message)) return { cause: 'unreachable', ...base }
  // MySQL's "Access denied for user … to database" (1044) is about rights, not the password.
  if (unexplained && LOGIN_REFUSED.test(message) && !/\bto database\b/i.test(message))
    return { cause: 'login-refused', ...base }
  if (report?.code !== undefined && FAILED_RUN_CODES.has(report.code))
    return { cause: 'failed-run', ...base }
  if (report !== undefined && !unexplained && exitCode === EXIT_VALIDATION)
    return { cause: 'project', ...base }
  return { cause: 'other', ...base }
}

/**
 * The framework's hint, unless it is the generic "report the bug" one, which is wrong advice for a
 * setup problem the installer already explains.
 *
 * @example
 * usefulHint({ cause: 'project', message: '…', hint: 'Fix: set these keys …' }) // 'Fix: set these keys …'
 */
export function usefulHint(failure: CommandFailure): string | undefined {
  return failure.hint === undefined || /report the bug/i.test(failure.hint)
    ? undefined
    : failure.hint
}
