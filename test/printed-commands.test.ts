/**
 * Every command the installer prints, writes into a generated app, or runs must work as printed:
 *
 * 1. every `node strut <command>` (and `npx strutvane <command>`) exists: in the framework, in
 *    `@strutvane/auth`, or in the app's own `strut.js`;
 * 2. every `npm create strutvane@<tag>` / `npx create-strutvane@<tag>` names a dist-tag npm has.
 *
 * Why: the installer ran `node strut db:prepare` and printed `node strut docker:prod`, commands no
 * package had. Then the 2026-12-01 demo run (create-strutvane 0.2.0-next.5) printed
 * `node strut user:password <email>` (no package has it) and `npm create strutvane@next …` (npm
 * has no `next` tag since decision #131). This test did not catch `user:password` because it was
 * allow-listed as "not provided yet": a known gap that stayed green and shipped. So there is no
 * such list any more: the installer's own text names only commands that exist. It also only read
 * `src/` literals, so text the generated app gets from the vendored skeleton, and a command built
 * at runtime (`node strut ${name}`), slipped past. Now the rendered apps and the "Ready" summary
 * are scanned too, and a command assembled at runtime fails the scan.
 *
 * The framework's and auth's lists are copied from their sources (test/fixtures/framework-commands.ts
 * says where and when); `strut.js`'s own commands are read from the vendored skeleton, so a
 * skeleton update is checked too. The dist-tags are in test/fixtures/npm-dist-tags.ts.
 */
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import ts from 'typescript'
import { afterAll, describe, expect, it } from 'vitest'
import { helpText } from '../src/args.ts'
import { equivalentCommand, readyLines, unfinishedLines } from '../src/finish.ts'
import { type Answers, type ProjectOptions, resolveOptions } from '../src/options.ts'
import { swallowedFlagsMessage } from '../src/swallowed-flags.ts'
import { renderProject } from '../src/templates/project.ts'
import { DIST_TAG } from '../src/version.ts'
import {
  AUTH_COMMANDS,
  FRAMEWORK_COMMANDS,
  PACKAGE_INSTALL_COMMANDS,
} from './fixtures/framework-commands.ts'
import { NPM_DIST_TAGS } from './fixtures/npm-dist-tags.ts'
import { tempFolder } from './helpers/fakes.ts'

const ROOT = join(import.meta.dirname, '..')
const SRC = join(ROOT, 'src')
const TEMPLATE = join(ROOT, 'skeleton', 'template')

/** Commands that must never come back (they never existed). */
const NEVER: readonly string[] = ['db:prepare', 'docker:prod', 'user:password', 'token:create']

/**
 * Text the generated app gets VERBATIM from the vendored skeleton that names a command no package
 * has. The installer cannot fix these without hand-editing `skeleton/` (forbidden: it is refreshed
 * only by `npm run vendor:skeleton`), so they are reported to strutvane-skeleton and pinned here,
 * file by file. Each entry is accepted only in that file and only while the vendored skeleton file
 * itself contains it (so the installer can never add one), and the test fails once an entry is no
 * longer found (then delete it). The installer's own text has no such list.
 *
 * Empty since skeleton e2bd0ce (strutvane-skeleton#10/#11): its comments name `node strut add
 * <name>` instead of `install:redis`, `install:files` and `install:<name>`, which framework 0.4
 * did not have. Framework 0.5 has `install:<name>` for an installed package that declares an
 * installer (`PACKAGE_INSTALL_COMMANDS`), and the 0.5 skeleton documents it. The list and its
 * check stay, so a future skeleton gap is pinned the same way.
 */
const SKELETON_GAPS: readonly { readonly path: string; readonly command: string }[] = []

/** How strut.js names its exact pin (`create-strutvane@` + `${version}`), without a placeholder. */
const STRUT_JS_PIN = ['$', '{version}'].join('')

/** A command built at runtime (`node strut ${name}`): never accepted, it can't be checked. */
const DYNAMIC = '<built at runtime>'

/**
 * Functions that only forward their `args` to `node strut` (`[..., 'strut.js', ...args]`). Their
 * own spread is not a command; every call to them is checked instead (see `runStrut` below).
 */
const FORWARDERS: readonly string[] = ['runStrut']

/** Is this array element `...args` inside one of the {@link FORWARDERS}? */
function forwards(element: ts.Expression): boolean {
  if (!ts.isSpreadElement(element)) return false
  for (let node: ts.Node | undefined = element; node !== undefined; node = node.parent)
    if (ts.isFunctionDeclaration(node)) return FORWARDERS.includes(node.name?.text ?? '')
  return false
}

/** Every `.ts` file under a folder. */
function sources(folder: string): string[] {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.ts'))
    .map((entry) => join(entry.parentPath, entry.name))
    .sort()
}

/** The commands `strut.js` answers itself (setup, services:*, db:shell, the pass-throughs). */
function strutJsCommands(): string[] {
  const text = readFileSync(join(TEMPLATE, 'strut.js'), 'utf8')
  const own = [...text.matchAll(/command === '([a-z][a-z0-9:-]*)'/g)].map((match) => match[1] ?? '')
  const passThrough = /PASS_THROUGH = new Set\(\[([^\]]*)\]\)/.exec(text)?.[1] ?? ''
  return [...own, ...[...passThrough.matchAll(/'([a-z]+)'/g)].map((match) => match[1] ?? '')]
}

/** A command name, with `install:<name>`-style placeholders read as `install:*`. */
function normalise(command: string): string {
  return command.endsWith(':') ? `${command}*` : command
}

/** The ways a command of the app's CLI is written: `node strut`, `node strut.js`, `npx strutvane`. */
const CLI = String.raw`(?:node strut(?:\.js)?|npx strutvane)`

/** `node strut <command>` inside some text (also `node strut.js <command>`, `npx strutvane …`). */
function commandsInText(text: string): string[] {
  return [...text.matchAll(new RegExp(`${CLI} ([a-z][a-z0-9:-]*)`, 'g'))].map((match) =>
    normalise(match[1] ?? ''),
  )
}

/** Text that ends right where a command name should start: the name is added at runtime. */
function endsBeforeCommand(text: string): boolean {
  return new RegExp(`${CLI} ?$`).test(text)
}

/** `strutvane@<tag>`, `create-strutvane@<tag>`, `@strutvane/<name>@<tag>` inside some text. */
const TAGGED = /(@strutvane\/[a-z0-9-]+|(?<![\w@/-])(?:create-)?strutvane)@([^\s'"`)\],;]*)/g

interface Use {
  readonly command: string
  readonly where: string
}

interface Tag {
  readonly tag: string
  readonly where: string
}

/** Every command a source file prints, writes or runs, and every tag it prints, with file:line. */
function scanSource(file: string): { uses: Use[]; tags: Tag[] } {
  const text = readFileSync(file, 'utf8')
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)
  const uses: Use[] = []
  const tags: Tag[] = []
  const at = (node: ts.Node): string =>
    `${relative(ROOT, file).split('\\').join('/')}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`
  const literal = (node: ts.Node | undefined): string | undefined =>
    node !== undefined && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))
      ? node.text
      : undefined
  /** One piece of literal text; `next` is the expression right after it (template spans). */
  const piece = (node: ts.Node, value: string, next: ts.Expression | undefined): void => {
    for (const command of commandsInText(value)) uses.push({ command, where: at(node) })
    // `node strut ${name}` and `'node strut ' + name`: the command is added at runtime.
    if (endsBeforeCommand(value)) uses.push({ command: DYNAMIC, where: at(node) })
    for (const match of value.matchAll(TAGGED)) {
      const tag = match[2] ?? ''
      const atEnd = (match.index ?? 0) + match[0].length === value.length
      // `strutvane@${DIST_TAG}` is the one accepted way to name the tag at runtime.
      if (tag === '' && atEnd && next !== undefined)
        tags.push({
          tag: ts.isIdentifier(next) && next.text === 'DIST_TAG' ? DIST_TAG : next.getText(source),
          where: at(node),
        })
      else tags.push({ tag, where: at(node) })
    }
  }
  const visit = (node: ts.Node): void => {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))
      piece(node, node.text, undefined)
    if (ts.isTemplateExpression(node)) {
      piece(node.head, node.head.text, node.templateSpans[0]?.expression)
      for (const [index, span] of node.templateSpans.entries())
        piece(span.literal, span.literal.text, node.templateSpans[index + 1]?.expression)
    }
    // Spawned: ['strut.js', '<command>', ...] and ['node', 'strut', '<command>', ...].
    if (ts.isArrayLiteralExpression(node)) {
      const items = node.elements.map((element) => literal(element))
      const index =
        items[0] === 'strut.js' ? 1 : items[0] === 'node' && items[1] === 'strut' ? 2 : -1
      const element = index === -1 ? undefined : node.elements[index]
      if (element !== undefined && !forwards(element))
        uses.push({ command: items[index] ?? DYNAMIC, where: at(node) })
    }
    // runStrut(context, ['<command>', ...])
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      FORWARDERS.includes(node.expression.text)
    ) {
      const list = node.arguments[1]
      const command =
        list !== undefined && ts.isArrayLiteralExpression(list)
          ? literal(list.elements[0])
          : undefined
      uses.push({ command: command ?? DYNAMIC, where: at(node) })
    }
    // TemplateHead/Middle/Tail are no string literals, so the pieces above are read only once.
    ts.forEachChild(node, visit)
  }
  visit(source)
  return { uses, tags }
}

const SCANNED = sources(SRC).map(scanSource)
const USES = SCANNED.flatMap((scan) => scan.uses)
const SOURCE_TAGS = SCANNED.flatMap((scan) => scan.tags)
const KNOWN = new Set([
  ...FRAMEWORK_COMMANDS,
  ...AUTH_COMMANDS,
  ...PACKAGE_INSTALL_COMMANDS,
  ...strutJsCommands(),
])

/**
 * Answer sets that between them reach every branch of the generated text: each sign-in mode,
 * teams on SQLite and PostgreSQL, Docker and no Docker, the API-only stack, the deploy recipes, the
 * dev container, and a typed admin password.
 */
const ANSWER_SETS: readonly Answers[] = [
  {},
  { auth: 'none' },
  { auth: 'magic-link' },
  { teams: true },
  { teams: true, database: 'postgres', docker: true },
  { database: 'mysql', docker: true, deploy: 'docker', devContainer: true },
  { stack: 'api', deploy: 'node' },
  { adminPasswordMode: 'type' },
]

interface Rendered {
  readonly answers: Answers
  readonly options: ProjectOptions
  readonly files: readonly { readonly path: string; readonly content: string }[]
  /** The "Ready" box, the unfinished-setup message and the repeat command, as printed. */
  readonly printed: string
}

const FOLDERS: string[] = []
afterAll(() => {
  for (const path of FOLDERS) rmSync(path, { recursive: true, force: true })
})

/** Render each answer set for real (its `.env` written, so the "Ready" box can read it). */
function renderAll(): Rendered[] {
  const cwd = tempFolder('printed-')
  FOLDERS.push(cwd)
  return ANSWER_SETS.map((answers, index) => {
    const options = resolveOptions({ name: `app-${index}`, ...answers }, cwd)
    const files = renderProject(options)
    mkdirSync(options.directory, { recursive: true })
    writeFileSync(
      join(options.directory, '.env'),
      files.find((file) => file.path === '.env')?.content ?? '',
    )
    const printed = [
      ...readyLines(options, []),
      ...readyLines(options, [], false),
      ...readyLines(options, [], true, true), // H-07: password made but withheld (non-interactive)
      ...readyLines(options, [{ label: 'Password', value: 'example-shown-once' }]), // trufflehog:ignore
      ...unfinishedLines(options, ['database', 'migrate']),
      equivalentCommand(options),
    ].join('\n')
    return { answers, options, files, printed }
  })
}

const RENDERED = renderAll()

/** A skeleton gap is accepted only in its file, and only while the vendored file has it. */
function isSkeletonGap(path: string, command: string): boolean {
  return SKELETON_GAPS.some(
    (gap) =>
      gap.path === path &&
      gap.command === command &&
      commandsInText(readFileSync(join(TEMPLATE, gap.path), 'utf8')).includes(command),
  )
}

describe('every command the installer prints or runs exists', () => {
  it('finds the commands it should (the scan itself works)', () => {
    const found = new Set(USES.map((use) => use.command))
    for (const expected of [
      'migrate',
      'migrate:status',
      'auth:migration',
      'auth:user:password',
      'list',
      'services:up',
    ])
      expect(found, expected).toContain(expected)
    expect(strutJsCommands()).toEqual(
      expect.arrayContaining(['setup', 'services:up', 'services:down', 'db:shell', 'shell', 'npm']),
    )
  })

  it('the scan sees a missing command, a command built at runtime and a wrong tag', () => {
    // The checks below are only as good as the scanner: prove it sees each failure class.
    const scan = scanSource(join(ROOT, 'test', 'fixtures', 'printed-commands-sample.txt'))
    expect(scan.uses.map((use) => use.command)).toEqual([
      'user:password',
      DYNAMIC, // `run node strut ${name} now`
      DYNAMIC, // 'node strut ' + name
      'token:create', // npx strutvane token:create
      DYNAMIC, // ['strut.js', ...args] outside a forwarder
      DYNAMIC, // runStrut(context, list): not a literal list
    ])
    expect(scan.tags.map((tag) => tag.tag)).toEqual(['tag', 'next', DIST_TAG])
  })

  it('names only commands of the framework, @strutvane/auth or strut.js (src/, no exceptions)', () => {
    const unknown = USES.filter((use) => !KNOWN.has(use.command)).map(
      (use) => `${use.where}: node strut ${use.command}`,
    )
    expect(unknown).toEqual([])
  })

  it('every generated file and the "Ready" summary name only commands that exist', () => {
    const unknown: string[] = []
    for (const { answers, files, printed } of RENDERED) {
      const label = JSON.stringify(answers)
      for (const file of files)
        for (const command of commandsInText(file.content))
          if (!KNOWN.has(command) && !isSkeletonGap(file.path, command))
            unknown.push(`${label} ${file.path}: node strut ${command}`)
      for (const command of commandsInText(printed))
        if (!KNOWN.has(command)) unknown.push(`${label} printed: node strut ${command}`)
    }
    expect([...new Set(unknown)]).toEqual([])
  })

  it('tells people to set a password with auth:user:password, never with a flag', () => {
    const email = RENDERED[0]
    expect(email?.printed).toContain(
      `Set one with: node strut auth:user:password ${email?.options.adminEmail ?? ''}`,
    )
    const readme = email?.files.find((file) => file.path === 'README.md')?.content ?? ''
    expect(readme).toContain('node strut auth:user:password <email>')
    expect(readme).toContain('--password-env')
    for (const { files, printed } of RENDERED)
      for (const text of [printed, ...files.map((file) => file.content)])
        expect(text).not.toMatch(/auth:user:password\s+\S+\s+--password[ =]/)
  })

  it('keeps the skeleton gaps current (each still in the skeleton and in a generated app)', () => {
    for (const gap of SKELETON_GAPS) {
      const vendored = commandsInText(readFileSync(join(TEMPLATE, gap.path), 'utf8'))
      expect(vendored, `${gap.path} no longer names ${gap.command}: remove it`).toContain(
        gap.command,
      )
      expect(KNOWN.has(gap.command), `${gap.command} exists now: remove it`).toBe(false)
      const generated = RENDERED.some(({ files }) =>
        files.some(
          (file) => file.path === gap.path && commandsInText(file.content).includes(gap.command),
        ),
      )
      expect(generated, `${gap.path} is no longer generated with ${gap.command}`).toBe(true)
    }
  })

  it('never runs or prints commands that never existed', () => {
    expect(USES.filter((use) => NEVER.includes(use.command))).toEqual([])
    for (const command of NEVER) expect(KNOWN.has(command), command).toBe(false)
  })

  it('checks the own-server database with a command the framework really has', () => {
    const database = USES.filter((use) => use.where.startsWith('src/steps/database.ts'))
    expect(database.map((use) => use.command)).toContain('migrate:status')
    for (const use of database) expect(KNOWN.has(use.command), use.where).toBe(true)
  })
})

describe('every printed npm create / npx command names a dist-tag npm has', () => {
  it('DIST_TAG is a tag npm has (latest, decision #131)', () => {
    expect(NPM_DIST_TAGS).toContain(DIST_TAG)
    expect(DIST_TAG).toBe('latest')
  })

  it('src/ names the tag only as a tag npm has, or through DIST_TAG', () => {
    // help (3), the repeat command, the missing-name message, the swallowed-flags message (2)
    expect(SOURCE_TAGS.length).toBeGreaterThanOrEqual(7)
    const wrong = SOURCE_TAGS.filter((tag) => !NPM_DIST_TAGS.includes(tag.tag)).map(
      (tag) => `${tag.where}: @${tag.tag}`,
    )
    expect(wrong).toEqual([])
  })

  it('the help, for a pre-release and a release, and the swallowed-flags message', () => {
    const texts = [
      helpText('0.2.0-next.6'),
      helpText('1.0.0'),
      swallowedFlagsMessage({ npm_config_user_agent: 'npm/11.19.0', npm_config_db: 'sqlite' }, [
        'my-app',
        'sqlite',
      ]) ?? '',
    ]
    for (const text of texts) {
      const found = [...text.matchAll(TAGGED)].map((match) => match[2] ?? '')
      expect(found.length).toBeGreaterThan(0)
      for (const tag of found) expect(NPM_DIST_TAGS, text).toContain(tag)
    }
  })

  it('the "Ready" summary and every generated file', () => {
    const wrong: string[] = []
    for (const { answers, files, printed } of RENDERED) {
      for (const match of printed.matchAll(TAGGED))
        if (!NPM_DIST_TAGS.includes(match[2] ?? ''))
          wrong.push(`${JSON.stringify(answers)} printed: ${match[0]}`)
      for (const file of files)
        for (const match of file.content.matchAll(TAGGED)) {
          // strut.js resumes setup with the exact version recorded in strutvane.json (the one
          // that created the app, so it is on npm).
          const exactPin = file.path === 'strut.js' && match[2] === STRUT_JS_PIN
          if (!NPM_DIST_TAGS.includes(match[2] ?? '') && !exactPin)
            wrong.push(`${file.path}: ${match[0]}`)
        }
    }
    expect([...new Set(wrong)]).toEqual([])
    for (const { printed } of RENDERED)
      expect(printed).toContain(`npm create strutvane@${DIST_TAG} `)
  })
})
