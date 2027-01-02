/**
 * Step "migrate": copy auth's migrations into the app (`node strut auth:migration`, apps with
 * sign-in), then run the app's own `node strut migrate --seed`.
 *
 * Why call the app instead of migrating from the installer: the app's CLI is what developers run
 * every day, so setup exercises the exact same code path (and package migrations the app
 * installed). The contract with `node strut`:
 * - without Docker: spawned as `<node> strut.js migrate --seed`, cwd = the project, no shell;
 * - Docker mode: `docker compose -p <app> ... exec -T -e STRUT_SEED_ADMIN_PASSWORD app node strut
 *   migrate --seed` (inside the app container, where STRUTVANE_IN_CONTAINER=1 stops forwarding);
 * - the first admin's one-time password travels only in STRUT_SEED_ADMIN_PASSWORD (environment);
 *   the seeder prints "Admin created: <email>" when it used it;
 * - exit 0 = migrated and seeded; any other exit is read by its cause, not its number
 *   (command-failure.ts): a login without rights (exit 5, `database_permission_denied`: the GRANT
 *   from its hint), a server that did not answer or refused the login (exit 1, the driver's words
 *   in an unexpected error), the app's own files or settings (exit 3: `.env`, a migration file),
 *   a migration or seeder the database refused (exit 1), and anything else with the framework's
 *   own message and hint. Exit 3 is never "unreachable": it is the framework's validation code.
 *   In Docker mode the output may be Docker's own (`docker compose exec` never reached the
 *   framework): a container that is not running, an engine that does not answer, Compose refusing
 *   its input; each is said as such (issue #25);
 * - apps with sign-in: `node strut auth:migration` runs first, because the first admin's seeder
 *   (@strutvane/auth's createFirstAdmin()) needs auth's tables, and those arrive as ordinary
 *   migration files the app owns. It is idempotent (files already there are left alone), so a
 *   retry or a fresh clone's setup runs it again safely;
 * - then the framework's table migrations the answers need (`node strut cache:table`,
 *   `node strut queue:table`: the database cache store and queue, acceptance G-07). Those commands
 *   refuse to write a second copy, so each is skipped when its migration is already there;
 * - before all of that, each picked catalogue add-on's installer: `node strut add <package> --yes`
 *   (see add-ons.ts; acceptance N-06). It comes first so every provider, config file and migration
 *   an add-on brings is in place before anything boots the app or migrates;
 * - after a successful migrate, the Redis answer switches `CACHE_STORE` / `SESSION_DRIVER` to
 *   `redis` when Redis answers (redis-cache.ts, issue #60): only now is the add-on's store there;
 * - all output goes to the setup log (password redacted); the last lines are shown on failure.
 *
 * @module
 */
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { addOnInstalls } from '../add-ons.ts'
import { type CommandResult, lastLines } from '../spawn.ts'
import { type FrameworkTable, frameworkTables } from '../templates/env.ts'
import { type CommandFailure, commandFailure, usefulHint } from './command-failure.ts'
import { execInApp } from './compose.ts'
import { frameworkPermissionFailure, permissionFailure } from './database-rights.ts'
import { connectionProblem, readEnvelope } from './own-server-check.ts'
import { REDIS_PROBE_KEY, type RedisSwitch, switchToRedis } from './redis-cache.ts'
import { failed, retryHint, type Step, type StepContext, type StepOutcome } from './types.ts'

/** The environment variable that carries the first admin's one-time password to the seeder. */
export const ADMIN_PASSWORD_VARIABLE = 'STRUT_SEED_ADMIN_PASSWORD'

/**
 * Run `node strut <args>` in the app: inside the app container in Docker mode (`-e NAME` copies
 * each value from our environment, so values stay off argv), else `<node> strut.js` in the project.
 */
function runStrut(
  context: StepContext,
  args: readonly string[],
  env: Readonly<Record<string, string>> = {},
  redact: readonly string[] = [],
): Promise<CommandResult> {
  return context.options.docker
    ? execInApp(context, ['node', 'strut', ...args], { env, redact })
    : context.spawn({
        command: context.execPath,
        args: ['strut.js', ...args],
        cwd: context.directory,
        env,
        logFile: context.logFile,
        redact,
      })
}

/**
 * Is a recorded migrate still there (acceptance I-05)? The database can be replaced outside setup
 * (a removed Docker `db-data` volume, a dropped database): when `node strut migrate:status --json`
 * says NO migration has run, the step runs again (migrations, seeders and the first admin).
 *
 * Deliberately narrow: only an empty migration history counts. Pending migrations you wrote after
 * setup are yours to run (`node strut migrate`), and a status that cannot be read (the command
 * failed, no envelope) keeps the record: re-seeding on a guess could change a working database.
 *
 * @example
 * await databaseStillMigrated(context) // 'The database has no migrations run ...'
 */
export async function databaseStillMigrated(context: StepContext): Promise<string | undefined> {
  let output: string
  try {
    output = (await runStrut(context, ['migrate:status', '--json'])).output
  } catch {
    return undefined // could not ask: keep the record (see above)
  }
  const envelope = readEnvelope(output)
  if (envelope === undefined || !envelope.ok) return undefined
  const data = envelope.data
  const ran: unknown =
    typeof data === 'object' && data !== null ? Reflect.get(data, 'ran') : undefined
  if (!Array.isArray(ran) || ran.length > 0) return undefined
  return 'The database has no migrations run (a new or emptied database, e.g. a removed Docker volume): running migrations and seeders again.'
}

/** Whether `database/migrations` already holds the migration a table command writes. */
function hasMigration(directory: string, table: FrameworkTable): boolean {
  const folder = join(directory, 'database', 'migrations')
  return (
    existsSync(folder) && readdirSync(folder).some((file) => file.endsWith(table.migrationSuffix))
  )
}

/**
 * The migrate step.
 *
 * @example
 * await migrateStep.run(context) // { status: 'done', message: 'Migrations run (3 new, 3 total); Database seeded (1 record ensured)' }
 */
export const migrateStep: Step = {
  id: 'migrate',
  title: 'Running migrations and seeders (node strut migrate --seed)',
  needs: () => ['install', 'database'],
  applies: () => true,
  stillDone: databaseStillMigrated,
  run: async (context) => {
    const addOns = addOnInstalls(context.options)
    for (const addOn of addOns) {
      const added = await runStrut(context, ['add', addOn.name, '--yes', ...addOn.flags])
      if (added.code !== 0) {
        return failed(
          'command-failed',
          `node strut add ${addOn.name} failed (exit code ${added.code}), so its installer did not finish.`,
          `Fix the cause shown, then run: npm run setup  (it runs the installer again; installers are safe to repeat). Full log: ${context.logFile}`,
          lastLines(added.output, 8),
        )
      }
    }
    if (context.options.auth !== 'none') {
      const copied = await runStrut(context, ['auth:migration'])
      if (copied.code !== 0) {
        return failed(
          'command-failed',
          `node strut auth:migration failed (exit code ${copied.code}), so auth's migrations are not in database/migrations.`,
          `Fix the cause shown, then run: npm run setup  (full log: ${context.logFile})`,
          lastLines(copied.output, 8),
        )
      }
    }
    for (const table of frameworkTables(context.options)) {
      if (hasMigration(context.directory, table)) continue
      // Literal argument lists, so the printed-commands test can check each command exists.
      const written =
        table.command === 'cache:table'
          ? await runStrut(context, ['cache:table'])
          : await runStrut(context, ['queue:table'])
      if (written.code !== 0) {
        return failed(
          'command-failed',
          `${table.typed} failed (exit code ${written.code}), so its migration is not in database/migrations.`,
          `Fix the cause shown, then run: npm run setup  (full log: ${context.logFile})`,
          lastLines(written.output, 8),
        )
      }
    }
    // The first admin's one-time password: made here, handed over in the child's environment only
    // (never argv, never .env), hidden in the log, and shown once at the end (security review F-18).
    const typed = context.typedAdminPassword
    const adminPassword = typed ?? context.generatePassword()
    const env = { [ADMIN_PASSWORD_VARIABLE]: adminPassword }
    const result = await runStrut(context, ['migrate', '--seed'], env, [adminPassword])
    if (result.code === 0) {
      const lines = result.output.split(/\r?\n/)
      const summary = lines
        .filter((line) => /^(Migrations run|Database seeded|Admin )/.test(line))
        .join('; ')
      const ran = summary.length > 0 ? summary : 'Migrations and seeders run'
      const redis = redisNote(
        await switchToRedis(context.options, context.directory, () =>
          runStrut(context, ['cache:forget', REDIS_PROBE_KEY, '--store=redis']),
        ),
      )
      const message =
        (addOns.length === 0
          ? ran
          : `Add-ons installed (${addOns.map((addOn) => addOn.name).join(', ')}); ${ran}`) + redis
      // Only a newly created admin gets this password; an existing one keeps theirs.
      const created = lines.some((line) => line.startsWith('Admin created:'))
      // A typed password is already known to its owner, and email-link sign-in has no password
      // to show: in both cases nothing is shown.
      const show = created && typed === undefined && context.options.auth === 'email'
      return show
        ? { status: 'done', message, showOnce: { label: 'Password', value: adminPassword } }
        : { status: 'done', message }
    }
    return migrateFailure(context, result)
  },
}

/**
 * The Redis switch as the end of the step's message ('' when the Redis answer was not picked).
 *
 * @example
 * redisNote({ status: 'switched', sessions: true }) // '; cache and sessions on Redis'
 */
function redisNote(result: RedisSwitch): string {
  switch (result.status) {
    case 'not-asked':
      return ''
    case 'switched':
      return result.sessions ? '; cache and sessions on Redis' : '; cache on Redis'
    case 'not-reachable':
      return `; cache stays file: Redis did not answer${result.reason === '' ? '' : ` (${result.reason})`}`
  }
}

/**
 * The framework's own fix for a connection failure it named by code (framework 0.5.8+: its hint
 * names the `.env` keys, and for SQLite the file), without its closing "then run the command
 * again", which {@link retryHint} says in setup's words. `undefined` for older output.
 *
 * @example
 * frameworkFix({ cause: 'unreachable', code: 'database_unreachable', message: '…', hint: 'Start the database server, or point DB_HOST / DB_PORT in .env at the one that runs, then run the command again.' })
 * // 'Start the database server, or point DB_HOST / DB_PORT in .env at the one that runs'
 */
function frameworkFix(failure: CommandFailure): string | undefined {
  const hint = failure.keys === undefined ? undefined : usefulHint(failure)
  return hint
    ?.replace(/[,.]?\s*(?:Then|then) run the command again\.?\s*$/, '')
    .replace(/[.\s]+$/, '')
}

/**
 * Why `node strut migrate --seed` failed, said by its cause (command-failure.ts), with the
 * framework's own message and hint wherever it gave them. Never "could not be reached" unless the
 * driver said the server did not answer: exit code 3 is the framework's validation code (a bad
 * `.env`, a migration file the replay refuses), not a connection problem.
 *
 * @example
 * migrateFailure(context, { code: 3, output: 'error Invalid environment: 1 problem.\n  - DB_CONNECTION: …' })
 * // failed('command-failed', "node strut migrate --seed stopped on the app's own files or settings …", …)
 */
export function migrateFailure(context: StepContext, result: CommandResult): StepOutcome {
  const details = lastLines(result.output, 8)
  const failure = commandFailure(result.output, result.code)
  const log = `full log: ${context.logFile}`
  const fix = usefulHint(failure)
  const andThen = (first: string): string =>
    retryHint(context, fix === undefined ? first : `${fix.replace(/[.\s]+$/, '')}. ${first}`)
  switch (failure.cause) {
    case 'permission-denied':
      // A login that may connect but not create tables (PostgreSQL 15+ without CREATE on schema
      // public, MySQL without CREATE): the GRANT to run, not "report the bug" (acceptance B-14).
      // Framework 0.5.6+ says so itself, with the rights that are safe for the role that ran.
      return (
        frameworkPermissionFailure(context, result.output) ??
        failed('database-sql', failure.message, andThen('Do that'), details)
      )
    case 'unreachable':
      return failed(
        'database-unreachable',
        `The database could not be reached, so migrations did not run: ${failure.message}`,
        retryHint(
          context,
          // Framework 0.5.8+ names the keys (`data.keys`); in Docker mode the database is a service.
          context.options.docker
            ? `Start the database (node strut services:up) and check ${failure.keys ?? 'DB_HOST / DB_PORT'} in .env`
            : (frameworkFix(failure) ??
                'Start the database server and check DB_HOST / DB_PORT (or DB_URL) in .env'),
        ),
        // No raw output here or below: the driver's words are in the message, and the output
        // ends in the framework's generic "report the bug", which is wrong advice for this.
      )
    case 'login-refused':
      return failed(
        'database-connection',
        `The database refused the login, so migrations did not run: ${failure.message}`,
        retryHint(
          context,
          failure.keys === undefined
            ? 'Fix DB_USERNAME / DB_PASSWORD in .env (DB_MIGRATION_USERNAME / DB_MIGRATION_PASSWORD when set: migrations sign in with those)'
            : `Fix ${failure.keys} in .env (the account must exist on the server and may sign in from this computer)`,
        ),
      )
    case 'project':
      return failed(
        'command-failed',
        `node strut migrate --seed stopped on the app's own files or settings (exit code ${result.code}): ${failure.message}`,
        andThen(`Fix it (${log})`),
        details,
      )
    case 'failed-run':
      return failed(
        'command-failed',
        `A ${failure.code === 'seeder_failed' ? 'seeder' : 'migration'} failed (exit code ${result.code}): ${failure.message}`,
        andThen(`Fix it (${log})`),
        details,
      )
    // Docker mode: the command never reached the framework, because Docker itself refused it.
    case 'container-not-running':
      return failed(
        'command-failed',
        `The app container is not running, so migrations did not run (docker compose said: ${failure.message}).`,
        retryHint(
          context,
          'Start the containers with node strut services:up (setup also starts them again)',
        ),
      )
    case 'docker-engine':
      // 'command-failed', not 'docker-stopped': that kind offers switching to your own server or
      // SQLite, which this late (dependencies installed inside the container) would not work.
      return failed(
        'command-failed',
        `Docker stopped answering, so migrations did not run: ${failure.message}`,
        retryHint(context, 'Start Docker Desktop and wait until it says "running"'),
      )
    case 'docker':
      return failed(
        'command-failed',
        `Docker could not run node strut migrate --seed (exit code ${result.code}): ${failure.message}`,
        retryHint(context, `Fix it (${log})`),
        details,
      )
    case 'other': {
      // An older framework's driver message for a missing right (before 0.5.6): the installer's
      // own SQL. Otherwise the framework's words, unchanged: never a guess.
      const older = permissionFailure(context, connectionProblem(result.output))
      if (older !== undefined) return older
      return failed(
        'command-failed',
        `node strut migrate --seed failed (exit code ${result.code})${failure.message === '' ? '.' : `: ${failure.message}`}`,
        retryHint(
          context,
          `${fix === undefined ? '' : `${fix.replace(/[.\s]+$/, '')}. `}Read the ${log}`,
        ),
        details,
      )
    }
  }
}
