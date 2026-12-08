/**
 * The last screen: "Ready" with the URL, the first admin and the three commands, or "Setup is not
 * finished" with exactly what is left and the one command that finishes it.
 *
 * @module
 */
import { join } from 'node:path'
import { parseEnv } from './env-file.ts'
import {
  type Answers,
  answersOf,
  DATABASE_LABELS,
  type Design,
  designInfo,
  otherDesign,
  type ProjectOptions,
} from './options.ts'
import { projectPackages, QUESTIONS, type Question } from './question-registry.ts'
import { STATE_FILE, type StepId } from './setup-state.ts'
import { readEnvFile } from './steps/env-io.ts'
import type { ShowOnce } from './steps/types.ts'
import { CORE_TRAIN, DIST_TAG } from './version.ts'

/**
 * The same project as one non-interactive command, so it can be repeated (or pasted into CI).
 * Built from the registry: every question that applies writes its own flag, so a new question is
 * never missing here. The opener (Recommended/Custom) is left out: with `--yes` it changes nothing.
 *
 * @example
 * equivalentCommand(options)
 * // 'npm create strutvane@latest my-app -- --stack full --design crisp --ui admin --sign-in email ... --yes'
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
  const email = env.get('SEED_ADMIN_EMAIL') ?? ''
  if (options.auth === 'email') {
    lines.push(`${'Admin'.padEnd(13)}${email}`)
    for (const value of showOnce) {
      lines.push(
        `${value.label.padEnd(13)}${value.value}   (shown once; change it at first sign-in)`,
      )
    }
    if (showOnce.length === 0) lines.push(passwordLine(options, email, typedUsed, withheld))
  }
  if (options.auth === 'magic-link')
    lines.push(`${'Admin'.padEnd(13)}${email} (signs in with an emailed link; no password)`)
  if (options.auth === 'none') {
    // No sign-in is still deny by default: say how to get the token the API now requires.
    lines.push(
      `${'API'.padEnd(13)}every request needs an API token (no command creates one yet; public routes are listed in config/api.ts)`,
    )
  }
  lines.push(...addOnLines(options))
  lines.push(
    '',
    `${'Every day:'.padEnd(13)}cd ${options.name}; npm run dev`,
    `${'Commands:'.padEnd(13)}node strut list`,
    ...(options.design === undefined ? [] : [restyleLine(options.design)]),
    `${'Teammates:'.padEnd(13)}npm run setup   (after git clone)`,
    '',
    'The same project without questions:',
    equivalentCommand(options),
  )
  return lines
}

/**
 * One "Finish" line per picked catalogue add-on (health, redis, social login, ...).
 *
 * Why: setup adds the add-on as a dependency only. Its own installer (config, `.env` keys,
 * migrations, provider) runs with `node strut add <package>`, one package per call, and is
 * idempotent: running it on an installed package only runs the installer. Without this line a
 * picked add-on (for example the Redis cache store) is installed but unused, and nothing says so.
 * The core train is never listed: setup itself wires framework, auth, ui and the designs.
 *
 * @example
 * addOnLines(options) // ['Finish:      node strut add @strutvane/redis   (its config, .env and migrations)']
 */
function addOnLines(options: ProjectOptions): string[] {
  return projectPackages(answersOf(options))
    .filter((name) => !CORE_TRAIN.includes(name))
    .map(
      (name) => `${'Finish:'.padEnd(13)}node strut add ${name}   (its config, .env and migrations)`,
    )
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
    return `${label}not printed (runs with --yes, in CI or without a terminal never print it). Set one with: node strut auth:user:password ${email}`
  // The admin existed already, or setup was resumed after the seed: nothing new to show.
  return `${label}not shown here. Set one with: node strut auth:user:password ${email}`
}

/**
 * The lines of the "Setup is not finished" box.
 *
 * @example
 * unfinishedLines(options, ['database', 'migrate'])
 */
export function unfinishedLines(options: ProjectOptions, unfinished: readonly StepId[]): string[] {
  return [
    `The project is in ${options.directory}, but these steps are not done: ${unfinished.join(', ')}.`,
    `Progress is saved in ${join(...STATE_FILE)}. Fix the cause shown above, then run:`,
    '',
    `  cd ${options.name}; npm run setup`,
    '',
    'Setup continues from the first unfinished step.',
  ]
}
