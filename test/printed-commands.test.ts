/**
 * Every `node strut <command>` the installer prints, writes into a generated app, or runs must
 * exist: in the framework, in `@strutvane/auth`, or in the app's own `strut.js`.
 *
 * Why: the installer ran `node strut db:prepare` and printed `node strut docker:prod`, commands no
 * package had, so the "your own server" install path failed and the README/Dockerfile hints led
 * nowhere. The framework's and auth's lists are copied from their
 * sources (test/fixtures/framework-commands.ts says where and when); `strut.js`'s own commands are
 * read from the vendored skeleton, so a skeleton update is checked too.
 *
 * What is scanned: every string and template literal in `src/` (what can reach the terminal or a
 * generated file; comments are not printed) and the commands the steps spawn
 * (`['strut.js', '<command>']`, `runStrut(context, ['<command>'])`).
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { AUTH_COMMANDS, FRAMEWORK_COMMANDS } from './fixtures/framework-commands.ts'

const ROOT = join(import.meta.dirname, '..')
const SRC = join(ROOT, 'src')

/**
 * Commands the installer still names that NO package provides yet. Each is a known gap, reported
 * to its owner (framework `v2/app-runtime` NEXT.md, "what other repos must change"), and listed
 * here so it can't spread silently: the test fails when a new one appears AND when one of these
 * is no longer used (then delete it here).
 * - `install:teams` (the generated `config/tenancy.ts` comment): the per-package installer
 *   convention `install:<name>` of blueprint §3.3; the framework has `add <package>` today and no
 *   `install:*` command, and auth 0.2.0-next.2 has none either;
 * - `user:password`, `token:create`: not in auth 0.2.0-next.2 (it has `auth:user:create`).
 */
const NOT_PROVIDED_YET: readonly string[] = ['install:teams', 'user:password', 'token:create']

/** Commands that must never come back (they never existed). */
const NEVER: readonly string[] = ['db:prepare', 'docker:prod']

/** Every `.ts` file under a folder. */
function sources(folder: string): string[] {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.ts'))
    .map((entry) => join(entry.parentPath, entry.name))
    .sort()
}

/** The commands `strut.js` answers itself (setup, services:*, db:shell, the pass-throughs). */
function strutJsCommands(): string[] {
  const text = readFileSync(join(ROOT, 'skeleton', 'template', 'strut.js'), 'utf8')
  const own = [...text.matchAll(/command === '([a-z][a-z0-9:-]*)'/g)].map((match) => match[1] ?? '')
  const passThrough = /PASS_THROUGH = new Set\(\[([^\]]*)\]\)/.exec(text)?.[1] ?? ''
  return [...own, ...[...passThrough.matchAll(/'([a-z]+)'/g)].map((match) => match[1] ?? '')]
}

/** A command name, with `install:${name}`-style prefixes read as `install:*`. */
function normalise(command: string): string {
  return command.endsWith(':') ? `${command}*` : command
}

/** `node strut <command>` inside some text (also `node strut.js <command>`). */
function commandsInText(text: string): string[] {
  return [...text.matchAll(/node strut(?:\.js)? ([a-z][a-z0-9:-]*)/g)].map((match) =>
    normalise(match[1] ?? ''),
  )
}

interface Use {
  readonly command: string
  readonly where: string
}

/** Every command a source file prints, writes or runs, with file:line. */
function usesIn(file: string): Use[] {
  const text = readFileSync(file, 'utf8')
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)
  const uses: Use[] = []
  const at = (node: ts.Node): string =>
    `${relative(ROOT, file).split('\\').join('/')}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`
  const literal = (node: ts.Node | undefined): string | undefined =>
    node !== undefined && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))
      ? node.text
      : undefined
  const visit = (node: ts.Node): void => {
    const piece =
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node)
        ? node.text
        : undefined
    if (piece !== undefined)
      for (const command of commandsInText(piece)) uses.push({ command, where: at(node) })
    // Spawned: ['strut.js', '<command>', ...] and ['node', 'strut', '<command>', ...].
    if (ts.isArrayLiteralExpression(node)) {
      const items = node.elements.map((element) => literal(element))
      const index =
        items[0] === 'strut.js' ? 1 : items[0] === 'node' && items[1] === 'strut' ? 2 : -1
      const command = index === -1 ? undefined : items[index]
      if (command !== undefined) uses.push({ command, where: at(node) })
    }
    // runStrut(context, ['<command>', ...])
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'runStrut'
    ) {
      const list = node.arguments[1]
      const command =
        list !== undefined && ts.isArrayLiteralExpression(list)
          ? literal(list.elements[0])
          : undefined
      if (command !== undefined) uses.push({ command, where: at(node) })
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return uses
}

const USES = sources(SRC).flatMap(usesIn)
const KNOWN = new Set([...FRAMEWORK_COMMANDS, ...AUTH_COMMANDS, ...strutJsCommands()])

describe('every command the installer prints or runs exists', () => {
  it('finds the commands it should (the scan itself works)', () => {
    const found = new Set(USES.map((use) => use.command))
    for (const expected of ['migrate', 'migrate:status', 'auth:migration', 'list', 'services:up'])
      expect(found, expected).toContain(expected)
    expect(strutJsCommands()).toEqual(
      expect.arrayContaining(['setup', 'services:up', 'services:down', 'db:shell', 'shell', 'npm']),
    )
  })

  it('names only commands of the framework, @strutvane/auth or strut.js', () => {
    const unknown = USES.filter(
      (use) => !KNOWN.has(use.command) && !NOT_PROVIDED_YET.includes(use.command),
    ).map((use) => `${use.where}: node strut ${use.command}`)
    expect(unknown).toEqual([])
  })

  it('never runs or prints db:prepare or docker:prod (they never existed)', () => {
    expect(USES.filter((use) => NEVER.includes(use.command))).toEqual([])
    for (const command of NEVER) expect(KNOWN.has(command), command).toBe(false)
  })

  it('keeps the list of commands no package provides yet short and current', () => {
    const used = new Set(USES.map((use) => use.command))
    for (const command of NOT_PROVIDED_YET) {
      expect(used.has(command), `${command} is no longer used: remove it from the list`).toBe(true)
      expect(KNOWN.has(command), `${command} exists now: remove it from the list`).toBe(false)
    }
  })

  it('checks the own-server database with a command the framework really has', () => {
    const database = USES.filter((use) => use.where.startsWith('src/steps/database.ts'))
    expect(database.map((use) => use.command)).toContain('migrate:status')
    for (const use of database) expect(KNOWN.has(use.command), use.where).toBe(true)
  })
})
