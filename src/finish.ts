/**
 * The last screen: "Ready" with the URL, the first admin and the three commands, or "Setup is not
 * finished" with exactly what is left and the one command that finishes it.
 *
 * @module
 */
import { join } from 'node:path'
import { addOnInstalls } from './add-ons.ts'
import { parseEnv } from './env-file.ts'
import {
  type Answers,
  answersOf,
  DATABASE_LABELS,
  type Design,
  designInfo,
  isEmail,
  otherDesign,
  type ProjectOptions,
} from './options.ts'
import { commandAfterCd, commandIn } from './project-target.ts'
import { QUESTIONS, type Question } from './question-registry.ts'
import { STATE_FILE, type StepId } from './setup-state.ts'
import { readEnvFile } from './steps/env-io.ts'
import type { ShowOnce } from './steps/types.ts'
import { DIST_TAG } from './version.ts'

/**
 * The same project as one non-interactive command, so it can be repeated (or pasted into CI).
 * Built from the registry: every question that applies writes its own flag, so a new question is
 * never missing here. The opener (Recommended/Custom) is left out: with `--yes` it changes nothing.
 *
 * @example
 * equivalentCommand(options)
 * // 'npm create strutvane@latest my-app -- --stack full --design strata --ui admin --sign-in email ... --yes'
 */
export function equivalentCommand(options: ProjectOptions): string {
  const answers = answersOf(options)
  const words = QUESTIONS.filter(
    (q) => q.id !== 'mode' && q.when(answers) && (q.visible(answers) || !isDefault(q, answers)),
  ).flatMap((q) => q.flagWords(answers))
  const preview = options.previewCatalogue ? ['--preview-catalogue'] : []
  return `npm create strutvane@${DIST_TAG} ${options.name} -- ${[...words, ...preview, '--yes'].join(' ')}`
}

/**
 * Does a hidden question hold its default? Then the command leaves it out: it would only repeat
 * what the installer picks anyway, and hidden questions are about packages not released yet.
 */
function isDefault(question: Question, answers: Answers): boolean {
  const rest: Record<string, unknown> = { ...answers }
  delete rest[question.id]
  return question.flagWords(answers).join(' ') === question.flagWords(rest).join(' ')
}

/**
 * The options with your own server's connection as `.env` has it now. Why: the command that
 * repeats the project is printed again on every `npm run setup`, and after you moved `.env` to
 * another login or server, repeating the answers from creation (`--db-user postgres`) printed a
 * setup that is no longer yours (acceptance B-15). Only well-formed values are taken; anything
 * else keeps the answer.
 *
 * @example
 * withCurrentConnection(options, new Map([['DB_USERNAME', 'c2app_user']])).connection?.username // 'c2app_user'
 */
export function withCurrentConnection(
  options: ProjectOptions,
  env: ReadonlyMap<string, string>,
): ProjectOptions {
  const connection = options.connection
  if (connection === undefined) return options
  const text = (key: string, fallback: string): string => {
    const value = env.get(key) ?? ''
    return value === '' || /[\s'"`\\]/.test(value) ? fallback : value
  }
  const port = Number(env.get('DB_PORT') ?? '')
  return {
    ...options,
    connection: {
      ...connection,
      host: text('DB_HOST', connection.host),
      port: Number.isInteger(port) && port > 0 && port < 65536 ? port : connection.port,
      database: text('DB_DATABASE', connection.database),
      username: text('DB_USERNAME', connection.username),
    },
  }
}

/**
 * The "Restyle" next step: where your own colours go, and how to switch to another design.
 * Why in the summary: the design was picked in a few seconds, so say right away it is not final.
 */
function restyleLine(design: Design): string {
  const other = otherDesign(design)
  const switchHint = other === undefined ? '' : `, or switch: node strut design:use ${other}`
  return `${'Restyle:'.padEnd(13)}resources/ui/theme.css${switchHint}`
}

/** How the database reads in the summary. */
function databaseLine(options: ProjectOptions, env: Map<string, string>): string {
  if (options.database === 'sqlite')
    return `SQLite (${env.get('DB_DATABASE') ?? 'database/database.sqlite'})`
  if (options.docker) {
    // What the host sees (for a GUI client); the app itself uses the "db" service name.
    return `${DATABASE_LABELS[options.database]} in Docker, 127.0.0.1:${env.get('FORWARD_DB_PORT') ?? '?'}/${env.get('DB_DATABASE') ?? ''}`
  }
  return `${DATABASE_LABELS[options.database]}, ${env.get('DB_HOST') ?? '?'}:${env.get('DB_PORT') ?? '?'}/${env.get('DB_DATABASE') ?? ''}`
}

/**
 * The lines of the "Ready" box.
 *
 * @param showOnce - values to show exactly once (the new admin's one-time password). Only passed
 *   in an interactive terminal: CI logs are kept and shared, so a password must never land there.
 * @param typedUsed - the admin was created with the password the user typed.
 * @param withheld - setup made a one-time password but this run is not interactive (`--yes`, CI,
 *   no terminal), so it was not printed. The box says so plainly and gives the command that sets
 *   one, instead of the old "shown once" promise the run could not keep (acceptance H-07).
 * @param cwd - where the user is: the "Every day" line's `cd` is relative to it, and left out
 *   when they are in the project already (B-22 `.`, B-23 a clone with another folder name).
 *   Without it, `cd <name>` as before.
 *
 * @example
 * readyLines(options, [{ label: 'Password', value: 'q7Vd-3kPz-Xm2c-8RtL' }])
 * readyLines(options, [], true, true) // "not printed: … node strut auth:user:password …"
 */
export function readyLines(
  options: ProjectOptions,
  showOnce: readonly ShowOnce[],
  typedUsed = true,
  withheld = false,
  cwd?: string,
): string[] {
  const env = parseEnv(readEnvFile(options.directory))
  const lines = [
    `${'App'.padEnd(13)}${env.get('APP_URL') ?? ''}`,
    `${'Database'.padEnd(13)}${databaseLine(options, env)}`,
  ]
  if (options.design !== undefined)
    lines.push(
      `${'Design'.padEnd(13)}${options.design} (${designInfo(options.design).packageName})`,
    )
  if (options.docker)
    lines.push(
      `${'Mail inbox'.padEnd(13)}http://localhost:${env.get('FORWARD_MAILPIT_PORT') ?? '8025'}`,
    )
  // From .env, which the user may have edited since: only a plain address is printed (it lands
  // in commands to paste), else the placeholder <email>.
  const email = commandEmail(env.get('SEED_ADMIN_EMAIL') ?? '')
  if (options.auth === 'email') {
    lines.push(
      `${'Admin'.padEnd(13)}${email === '<email>' ? 'SEED_ADMIN_EMAIL in .env (not a plain email address)' : email}`,
    )
    for (const value of showOnce) {
      lines.push(
        `${value.label.padEnd(13)}${value.value}   (shown once; change it at first sign-in)`,
      )
    }
    if (showOnce.length === 0) lines.push(passwordLine(options, email, typedUsed, withheld))
  }
  if (options.auth === 'magic-link')
    lines.push(`${'Admin'.padEnd(13)}${email} (signs in with an emailed link; no password)`)
  const token = tokenLine(options, email)
  if (token !== undefined) lines.push(token)
  if (options.auth === 'none') {
    // No sign-in is still deny by default: say how to get the token the API now requires.
    lines.push(
      `${'API'.padEnd(13)}every request needs an API token (no command creates one yet; public routes are listed in config/api.ts)`,
    )
  }
  lines.push(...addOnLines(options))
  lines.push(
    '',
    `${'Every day:'.padEnd(13)}${inProject(options, cwd, 'npm run dev')}`,
    `${'Commands:'.padEnd(13)}node strut list`,
    ...(options.design === undefined ? [] : [restyleLine(options.design)]),
    `${'Teammates:'.padEnd(13)}npm run setup   (after git clone)`,
    '',
    'The same project without questions:',
    equivalentCommand(withCurrentConnection(options, env)),
  )
  return lines
}

/**
 * How to get the first API token, for an app with sign-in and API tokens on (acceptance B-16:
 * calling the API from a script took four hand-made HTTP calls). `node strut auth:token:create`
 * comes with @strutvane/auth 0.5.3+ (`AUTH_RANGE`), prints the token once and never logs it. With
 * teams, a token reaches a team's data only when it is bound to that team (`--team`, B-19), so
 * the line says so. `undefined` without tokens (or without sign-in: no auth package, no command).
 *
 * @example
 * tokenLine(options, 'admin@acme.test')
 * // 'API token    node strut auth:token:create admin@acme.test --name "CI"   (printed once)'
 */
export function tokenLine(options: ProjectOptions, email: string): string | undefined {
  if (options.auth === 'none' || options.apiAccess !== 'tokens' || email === '') return undefined
  const team = options.teams ? ' --team <slug>' : ''
  const why = options.teams
    ? '(printed once; --team binds it to one team, without it the token reaches no team data)'
    : '(printed once; send it as Authorization: Bearer <token>)'
  return `${'API token'.padEnd(13)}node strut auth:token:create ${commandEmail(email)} --name "CI"${team}   ${why}`
}

/**
 * `email` as it may appear in a printed command: itself when it is a plain address
 * (`isEmail`, the rule the installer writes it with), `<email>` otherwise, `''` when unset. The
 * value comes from `.env`, which can change between runs (`--resume`), and a pasted command must
 * never carry anything but the address.
 *
 * @example
 * commandEmail('admin@acme.test') // 'admin@acme.test'
 * commandEmail('a@b.test; rm x')  // '<email>'
 */
export function commandEmail(email: string): string {
  if (email === '') return ''
  return isEmail(email) ? email : '<email>'
}

/**
 * The picked catalogue add-ons (health, redis, social login, ...), as one "Add-ons" line.
 *
 * Why no "Finish" lines any more (acceptance N-06): the migrate step runs each add-on's installer
 * itself (`node strut add <package> --yes`, add-ons.ts), so the box reports what was done, not
 * a to-do list that repeated on every `npm run setup`. A Redis answer adds which cache store the
 * app runs on (issue #60; D-11).
 *
 * @example
 * addOnLines(options) // ['Add-ons      @strutvane/health, @strutvane/redis (installed by setup)']
 */
function addOnLines(options: ProjectOptions): string[] {
  const names = addOnInstalls(options).map((addOn) => addOn.name)
  if (names.length === 0) return []
  const lines = [`${'Add-ons'.padEnd(13)}${names.join(', ')} (installed by setup)`]
  if (options.cache === 'redis') lines.push(`${'Cache'.padEnd(13)}${redisCacheNote(options)}`)
  if (options.docker) lines.push(...dockerAccessLines(options, names))
  return lines
}

/**
 * Docker mode: the log viewer and the inspector stay closed from your browser until you open
 * them (issue #20). Both open on their own only for a loopback connection in local development,
 * and Docker delivers a published port's requests from the container network's gateway, never
 * from loopback; trusting that gateway would open them to the whole network after a one-word
 * compose edit, so the add-ons refuse it on purpose. The box says the one thing to do instead,
 * with the keys from each add-on's README (`LOG_VIEWER_TOKEN`; the inspector's gate and
 * `INSPECTOR_ENABLED`).
 *
 * @example
 * dockerAccessLines(options, ['@strutvane/log-viewer'])
 * // ['Log viewer   http://localhost:3000/_strutvane/logs: in Docker it opens with a token ...']
 */
function dockerAccessLines(options: ProjectOptions, names: readonly string[]): string[] {
  const appUrl = (parseEnv(readEnvFile(options.directory)).get('APP_URL') ?? '').replace(/\/+$/, '')
  const lines: string[] = []
  if (names.includes('@strutvane/log-viewer'))
    lines.push(
      `${'Log viewer'.padEnd(13)}${appUrl}/_strutvane/logs: in Docker it opens with a token. Set LOG_VIEWER_TOKEN in .env (16+ random characters), then sign in with it on that page.`,
    )
  if (names.includes('@strutvane/inspector'))
    lines.push(
      `${'Inspector'.padEnd(13)}off until INSPECTOR_ENABLED=true in .env. In Docker it opens only through a gate: bind permissionGate() from @strutvane/inspector/provider in app/providers/app.provider.ts and grant inspector.view (see its README).`,
    )
  return lines
}

/**
 * The Redis answer's "Cache" line, read from `.env` (issue #60). The migrate step switches
 * `CACHE_STORE` (and `SESSION_DRIVER`) to `redis` once the add-on is installed and Redis answers
 * (`steps/redis-cache.ts`); the box says which store the app really uses. When Redis did not
 * answer, the app stays on `file`, and the line says what to start and the two keys to set, instead
 * of switching to a server that is not there (D-11).
 *
 * @example
 * redisCacheNote(options) // 'redis (CACHE_STORE=redis, SESSION_DRIVER=redis in .env)'
 */
function redisCacheNote(options: ProjectOptions): string {
  const env = parseEnv(readEnvFile(options.directory))
  if (env.get('CACHE_STORE') === 'redis') {
    const sessions = env.get('SESSION_DRIVER') === 'redis' ? ', SESSION_DRIVER=redis' : ''
    return `redis (CACHE_STORE=redis${sessions} in .env)`
  }
  const where = options.docker
    ? 'start the redis container (node strut services:up)'
    : 'start a Redis server at REDIS_HOST'
  return `file for now: Redis did not answer during setup. ${where}, then set CACHE_STORE=redis and SESSION_DRIVER=redis in .env`
}

/** The admin password line of the "Ready" box when no password is shown. */
function passwordLine(
  options: ProjectOptions,
  email: string,
  typedUsed: boolean,
  withheld: boolean,
): string {
  const label = 'Password'.padEnd(13)
  if (options.adminPasswordMode === 'type' && typedUsed)
    return `${label}the one you typed (never saved in a file)`
  if (withheld)
    return `${label}not printed (runs with --yes, in CI or without a terminal never print it). Set one with: node strut auth:user:password ${commandEmail(email) || '<email>'}`
  // The admin existed already, or setup was resumed after the seed: nothing new to show.
  return `${label}not shown here. Set one with: node strut auth:user:password ${commandEmail(email) || '<email>'}`
}

/**
 * The lines of the "Setup is not finished" box.
 *
 * The run then exits with code 2 ("created, setup unfinished"), and `npm create` answers any
 * non-zero code with its own "npm error code 2 / command failed" block, which reads like a crash
 * (acceptance D-21). The exit code stays (CI relies on it); the last line says in advance what
 * that block means, so the installer's message is the one that explains.
 *
 * @param cwd - where the user is (see {@link readyLines}); without it, `cd <name>`.
 * @example
 * unfinishedLines(options, ['database', 'migrate'])
 */
export function unfinishedLines(
  options: ProjectOptions,
  unfinished: readonly StepId[],
  cwd?: string,
): string[] {
  return [
    `The project is in ${options.directory}, but these steps are not done: ${unfinished.join(', ')}.`,
    `Progress is saved in ${join(...STATE_FILE)}. Fix the cause shown above, then run:`,
    '',
    `  ${inProject(options, cwd, 'npm run setup')}`,
    '',
    'Setup continues from the first unfinished step.',
    'If npm prints "npm error code 2" below, that only repeats this: the project exists, setup is not finished.',
  ]
}

/**
 * `command`, run in the project: after a `cd` relative to where the user is, alone when they are
 * in the project folder already, `cd <name>; ` when that is not known, and with no runnable `cd`
 * for a folder no shell quoting keeps literal (project-target.ts `commandIn`).
 *
 * @example
 * inProject(options, options.directory, 'npm run dev') // 'npm run dev'
 */
export function inProject(
  options: ProjectOptions,
  cwd: string | undefined,
  command: string,
): string {
  return cwd === undefined
    ? commandAfterCd(options.name, command)
    : commandIn(options.directory, cwd, command)
}
