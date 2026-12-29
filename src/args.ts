/**
 * Command-line flags: one flag for every question, so CI (and impatient people) never need a prompt.
 *
 * The question flags are not listed here: they come from the question registry, so a new question
 * gets its flag, its check and its `--help` line from its own registry entry.
 *
 * Parsing uses `node:util` `parseArgs` in strict mode: a typo such as `--databse` is an error with a
 * hint, never silently ignored.
 *
 * @module
 */
import { type ParseArgsOptionsConfig, parseArgs } from 'node:util'
import type { AnswerKey, Answers } from './options.ts'
import { availabilityProblems, QUESTION_GROUPS, QUESTIONS } from './question-registry.ts'
import { DIST_TAG } from './version.ts'

/** What the user asked the installer to do. */
export type Command = 'create' | 'resume' | 'help' | 'version'

/**
 * The parsed command line.
 *
 * @example
 * parseCommandLine(['my-app', '--db', 'sqlite', '--yes'])
 * // { command: 'create', answers: { name: 'my-app', database: 'sqlite' }, yes: true, ... }
 */
export interface ParsedArgs {
  readonly command: Command
  /** Only the answers given as flags. Missing ones are asked, or defaulted with `--yes`. */
  readonly answers: Answers
  /** `--yes`: accept the default for every question not given as a flag. */
  readonly yes: boolean
  /** `--dev` / `--no-dev`: start `npm run dev` at the end without asking. `undefined` = ask. */
  readonly dev: boolean | undefined
  /** Every positional argument, kept so stray ones can be explained (see swallowed-flags.ts). */
  readonly positionals: readonly string[]
  /** `--resume <dir>`: continue the setup of an existing project (used by `node strut setup`). */
  readonly resumeDirectory: string | undefined
  /** One line per renamed flag that was used under its old name (printed before anything else). */
  readonly notices: readonly string[]
}

/**
 * Flags renamed because npm swallows the old names without a trace when they come before "--"
 * (verified with npm 11.19.0: `--auth` becomes npm's own `--auth-type`, `--ci` its `--cidr`;
 * re-checked 2026-12-27: `--auth none` only warns "invalid config auth-type").
 * The old names still work after "--" (and with npx), with a one-line hint (decision #120).
 *
 * `--auth` also takes an auth kit (RFC-0030 §3.1): a value the `kit` question accepts goes there
 * (`--auth none` is the `none` kit, no sign-in at all), anything else to `question`
 * (`--auth email` is the sign-in method under the default kit).
 */
export const RENAMED_FLAGS: readonly {
  readonly old: string
  readonly now: string
  readonly question: AnswerKey
  readonly kit?: { readonly now: string; readonly question: AnswerKey }
}[] = [
  {
    old: 'auth',
    now: 'sign-in',
    question: 'auth',
    kit: { now: 'auth-kit', question: 'authKit' },
  },
  { old: 'ci', now: 'ci-workflow', question: 'ci' },
]

/** The command line could not be understood. `problems` are full sentences for the user. */
export class ArgsError extends Error {
  readonly problems: readonly string[]

  /** @param problems - one plain-language sentence per problem */
  constructor(problems: readonly string[]) {
    super(problems.join('\n'))
    this.name = 'ArgsError'
    this.problems = problems
  }
}

/** Flags that are not questions. */
const OTHER_FLAGS = {
  dev: { type: 'boolean' },
  yes: { type: 'boolean', short: 'y' },
  help: { type: 'boolean', short: 'h' },
  version: { type: 'boolean', short: 'v' },
  resume: { type: 'string' },
  // Developer flag: offer packages that are not published yet (decisions #3, #109).
  'preview-catalogue': { type: 'boolean' },
  // Old names of renamed flags (see RENAMED_FLAGS).
  auth: { type: 'string' },
  ci: { type: 'boolean' },
} as const satisfies ParseArgsOptionsConfig

/**
 * The flag table given to `parseArgs`: every registry flag plus the installer's own. Exported so
 * the swallowed-flag check knows our flag names.
 */
export const FLAGS: ParseArgsOptionsConfig = {
  ...Object.fromEntries(
    QUESTIONS.flatMap((question) =>
      question.flag === undefined
        ? []
        : [
            [
              question.flag.name,
              question.flag.multiple === true
                ? { type: question.flag.type, multiple: true }
                : { type: question.flag.type },
            ],
          ],
    ),
  ),
  ...OTHER_FLAGS,
}

/**
 * Parse the installer's arguments (without `node` and the script path).
 * Throws {@link ArgsError} listing every problem at once.
 *
 * @example
 * parseCommandLine(['my-app', '--no-git']).answers.git // false
 */
export function parseCommandLine(argv: readonly string[]): ParsedArgs {
  const { values, positionals, tokens } = parseStrict(argv)
  const problems: string[] = [...repeatedFlagProblems(tokens)]
  let answers: Answers = {}

  for (const question of QUESTIONS) {
    if (question.flag === undefined || question.id === 'name') continue
    const raw = values[question.flag.name]
    if (raw !== undefined) answers = { ...answers, ...question.read(raw, problems) }
  }
  const notices: string[] = []
  for (const renamed of RENAMED_FLAGS) {
    const raw = values[renamed.old]
    if (raw === undefined) continue
    const target = renamedTarget(renamed, raw)
    const question = QUESTIONS.find((candidate) => candidate.id === target.question)
    if (values[target.now] !== undefined) {
      problems.push(
        `--${renamed.old} is the old name of --${target.now}: give only --${target.now}`,
      )
    } else if (question !== undefined) {
      answers = { ...answers, ...question.read(raw, problems) }
      notices.push(
        `--${renamed.old} is now --${target.now} (the old name works only after "--"; npm swallows it otherwise).`,
      )
    }
  }
  const name = pickName(stringValue(values['name']), positionals, problems)
  if (name !== undefined) answers = { ...answers, name }
  if (values['preview-catalogue'] === true) answers = { ...answers, previewCatalogue: true }
  // A flag that brings a package that is not published yet is refused, with its plan (#109).
  problems.push(...availabilityProblems(answers))

  if (problems.length > 0) throw new ArgsError(problems)
  return {
    command: pickCommand(values),
    answers,
    yes: values['yes'] === true,
    dev: typeof values['dev'] === 'boolean' ? values['dev'] : undefined,
    positionals,
    resumeDirectory: stringValue(values['resume']),
    notices,
  }
}

/**
 * Where an old flag's value goes: the kit question when that question accepts the value,
 * otherwise the renamed question.
 */
function renamedTarget(
  renamed: (typeof RENAMED_FLAGS)[number],
  raw: unknown,
): { readonly now: string; readonly question: AnswerKey } {
  const kit = renamed.kit
  if (kit === undefined) return renamed
  const question = QUESTIONS.find((candidate) => candidate.id === kit.question)
  const probe: string[] = []
  question?.read(raw, probe)
  return question !== undefined && probe.length === 0 ? kit : renamed
}

const stringValue = (value: unknown): string | undefined =>
  typeof value === 'string' ? value : undefined

/** Run `parseArgs`, turning its terse errors into a friendly {@link ArgsError}. */
function parseStrict(argv: readonly string[]) {
  try {
    return parseArgs({
      args: [...argv],
      options: FLAGS,
      allowPositionals: true,
      // Lets `--no-git`, `--no-docker`, `--no-teams`, `--no-dev` mean "false".
      allowNegative: true,
      strict: true,
      // The tokens show a flag given twice (`parseArgs` itself keeps only the last value).
      tokens: true,
    })
  } catch (error) {
    throw new ArgsError([parseErrorMessage(error)])
  }
}

/**
 * `parseArgs`'s error in our words. Its unknown-option text advises "place it at the end of the
 * command after '--'", which is parser-internal advice that misleads `npm create` users, who
 * already need one `--` (acceptance B-21). An unknown flag gets the closest real one instead.
 */
function parseErrorMessage(error: unknown): string {
  const detail = error instanceof Error ? error.message : String(error)
  const code = error instanceof Error ? Reflect.get(error, 'code') : undefined
  const unknown = /^Unknown option '([^']+)'/.exec(detail)?.[1]
  if (code === 'ERR_PARSE_ARGS_UNKNOWN_OPTION' && unknown !== undefined) {
    const near = closestFlag(unknown)
    return `"${unknown}" is not an option.${near === undefined ? '' : ` Did you mean --${near}?`}`
  }
  return detail.replace(/\.$/, '')
}

/** Edit distance between two short strings (flag names), for "did you mean". */
function distance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index)
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i]
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      current.push(
        Math.min((previous[j] ?? 0) + 1, (current[j - 1] ?? 0) + 1, (previous[j - 1] ?? 0) + cost),
      )
    }
    previous = current
  }
  return previous[b.length] ?? 0
}

/** The real flag closest to a mistyped one (at most 2 edits away), or `undefined`. */
function closestFlag(typed: string): string | undefined {
  const name = typed.replace(/^-+/, '').replace(/^no-/, '')
  let best: { flag: string; cost: number } | undefined
  for (const flag of Object.keys(FLAGS)) {
    const cost = distance(name, flag)
    if (cost <= 2 && (best === undefined || cost < best.cost)) best = { flag, cost }
  }
  return best?.flag
}

/** One parsed token, as much of it as the repeat check reads. */
interface FlagToken {
  readonly kind: string
  readonly name?: string
  readonly rawName?: string
  readonly value?: string | undefined
}

/**
 * Flags that take one value but were given more than once with different values
 * (`--db sqlite --db postgres`, `--docker --no-docker`). `parseArgs` silently keeps the last one,
 * which once started Docker containers the user did not expect (acceptance B-21), so a conflict
 * is refused. The same value twice is harmless and accepted; list flags (`multiple`) repeat by
 * design.
 *
 * @example
 * repeatedFlagProblems(parseArgs({ ..., tokens: true }).tokens)
 * // ['--db was given twice ("sqlite" and "postgres"): keep one']
 */
export function repeatedFlagProblems(tokens: readonly FlagToken[]): string[] {
  const seen = new Map<string, string[]>()
  for (const token of tokens) {
    if (token.kind !== 'option' || token.name === undefined) continue
    const spec = FLAGS[token.name]
    if (spec === undefined || spec.multiple === true) continue
    const value =
      spec.type === 'boolean'
        ? token.rawName?.startsWith('--no-') === true
          ? `--no-${token.name}`
          : `--${token.name}`
        : `"${token.value ?? ''}"`
    const values = seen.get(token.name) ?? []
    if (!values.includes(value)) values.push(value)
    seen.set(token.name, values)
  }
  return [...seen]
    .filter(([, values]) => values.length > 1)
    .map(([name, values]) =>
      FLAGS[name]?.type === 'boolean'
        ? `${values.join(' and ')} were both given: keep one`
        : `--${name} was given more than once (${values.join(' and ')}): keep one`,
    )
}

/** The help/version flags win over everything else, like in every CLI people know. */
function pickCommand(values: Record<string, unknown>): Command {
  if (values['help'] === true) return 'help'
  if (values['version'] === true) return 'version'
  if (typeof values['resume'] === 'string') return 'resume'
  return 'create'
}

/** The name comes from the first positional or `--name`; both at once must agree. */
function pickName(
  flag: string | undefined,
  positionals: readonly string[],
  problems: string[],
): string | undefined {
  const positional = positionals[0]
  if (flag !== undefined && positional !== undefined && flag !== positional) {
    problems.push(`two different names were given ("${positional}" and --name "${flag}"): keep one`)
  }
  if (positionals.length > 1) {
    const extra = positionals
      .slice(1)
      .map((p) => `"${p}"`)
      .join(', ')
    problems.push(`unexpected extra argument ${extra}: only one project name is allowed`)
  }
  return flag ?? positional
}

/** Wrap a comma list at 96 columns, indented by two spaces. */
function wrap(text: string): string {
  const lines: string[] = []
  let line = ''
  for (const word of text.split(' ')) {
    if (line !== '' && line.length + word.length + 1 > 94) {
      lines.push(`  ${line}`)
      line = word
    } else {
      line = line === '' ? word : `${line} ${word}`
    }
  }
  if (line !== '') lines.push(`  ${line}`)
  return lines.join('\n')
}

/** One `--help` line: the flag, what it does, and its default (long flags wrap). */
function helpLine(usage: string, help: string, defaultLabel: string): string {
  const fallback = defaultLabel === '' ? '' : `  [${defaultLabel}]`
  return usage.length > 26
    ? `  ${usage}\n  ${''.padEnd(27)}${help}${fallback}`
    : `  ${usage.padEnd(27)}${help}${fallback}`
}

/**
 * The `--help` text. Question flags are listed by group straight from the registry, so the help
 * can never miss a question. Shows the `--` rule for `npm create` and the `npx` form.
 *
 * @example
 * process.stdout.write(helpText('0.0.0-spike'))
 */
export function helpText(version: string): string {
  const groups = QUESTION_GROUPS.map((group) => {
    const lines = QUESTIONS.filter(
      (q) => q.group === group && q.flag !== undefined && q.id !== 'name',
    ).flatMap((q) =>
      q.flag === undefined ? [] : [helpLine(q.flag.usage, q.flag.help, q.flag.defaultLabel)],
    )
    return lines.length === 0 ? '' : `${group}\n${lines.join('\n')}\n`
  }).filter((block) => block !== '')
  // Flags whose packages are not released yet (decisions #3, #109), and choices that are not
  // offered yet for another reason (`--sign-in none`, B-20), straight from the registry.
  const waiting = QUESTIONS.flatMap((q) => q.unreleased?.({}) ?? [])
  const unreleased =
    waiting.length === 0
      ? ''
      : `Not available yet (refused with their plan; --preview-catalogue lets you try the ones that wait for a package):\n${wrap(waiting.join(', '))}\n\n`
  const secrets = QUESTIONS.filter((q) => q.secretEnv !== undefined).map(
    (q) => `  ${q.secretEnv ?? ''}`.padEnd(29) + q.title,
  )
  return `create-strutvane ${version}: create a new Strutvane app

Usage
  npm create strutvane@${DIST_TAG} my-app
  npm create strutvane@${DIST_TAG} my-app -- --db postgres --yes   (npm needs -- before flags)
  npx create-strutvane@${DIST_TAG} my-app --db postgres --yes      (npx does not)

Questions you can answer with flags (default in [brackets])
${groups.join('\n')}
${unreleased}Secrets are never flags (shell history and CI logs keep flags). Without a terminal they come from:
${secrets.join('\n')}

Other options
  -y, --yes                  Use the default for every question not given
  --dev / --no-dev           Start npm run dev at the end (default: ask)
  -h, --help                 Show this help
  -v, --version              Show the version
  --preview-catalogue        Developer flag: also offer packages that are not released yet
                             (without it, a flag for such a package is refused with its plan)

Exit codes: 0 ready, 1 nothing created, 2 created but setup unfinished (run npm run setup),
130 cancelled.
`
}
