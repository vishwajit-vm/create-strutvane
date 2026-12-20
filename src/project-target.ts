/**
 * Where the project goes: `<cwd>/<name>`, or the current folder itself when the name is `.`
 * (`npm create strutvane@latest .`, like Vite and `laravel new .`; acceptance B-22).
 *
 * Why a separate step before the options: the options place the project at `<parent>/<name>`
 * (the name becomes the folder, the package name and the Compose project name), so `.` is turned
 * into the current folder's own name and its parent folder. The folder must then be empty, or
 * hold only `.git` (write-files.ts).
 *
 * @module
 */
import { basename, dirname, relative } from 'node:path'
import { suggestProjectName, validateProjectName } from './validate-name.ts'
import { DIST_TAG } from './version.ts'

/** The name that means "this folder". `./` and `.\` are typed too. */
export function isCurrentFolder(name: string | undefined): boolean {
  return name !== undefined && /^\.[/\\]?$/.test(name.trim())
}

/** The project's name and the folder it is created in. */
export interface ProjectTarget {
  /** The project name (for `.`, the current folder's own name). */
  readonly name: string
  /** The folder the project folder is in: the project is `<parent>/<name>`. */
  readonly parent: string
  /** The project is the current folder itself (`.`). */
  readonly here: boolean
}

/**
 * The name and parent folder for a typed name.
 *
 * @example
 * projectTarget('.', 'C:/code/acme')      // { name: 'acme', parent: 'C:/code', here: true }
 * projectTarget('my-app', 'C:/code')      // { name: 'my-app', parent: 'C:/code', here: false }
 */
export function projectTarget(name: string, cwd: string): ProjectTarget {
  if (!isCurrentFolder(name)) return { name, parent: cwd, here: false }
  return { name: basename(cwd), parent: dirname(cwd), here: true }
}

/**
 * Why the current folder's name cannot be the project name, or `undefined` when it can. The
 * message says what to do: rename the folder, or give a name (with a fixed one when possible).
 *
 * @example
 * currentFolderProblem('C:/code/My App')
 * // 'The current folder "My App" cannot be the project name: ... Rename the folder, or ...'
 */
export function currentFolderProblem(cwd: string): string | undefined {
  const name = basename(cwd)
  const problems = validateProjectName(name)
  if (problems.length === 0) return undefined
  const fixed = suggestProjectName(name)
  const example = fixed ?? 'my-app'
  return `The current folder "${name}" cannot be the project name (${problems.join('; ')}). Rename the folder, or create the project in a new folder: npm create strutvane@${DIST_TAG} ${example}`
}

/**
 * How a printed command reaches the project folder from where the user is (acceptance B-23):
 * - `here`: they are in it already (created with `.`, or a teammate's `npm run setup` in a clone
 *   whose folder has another name): the command alone;
 * - `cd`: `cd <folder>; ` first, the folder relative to where they are (`../`-style when it is
 *   beside or above, absolute on another Windows drive), as ONE word in PowerShell, Git Bash and
 *   POSIX shells ({@link shellWord});
 * - `open`: the folder name holds a character no quoting keeps literal in every one of those
 *   shells (a quote, a control or bidi character), so no runnable `cd` is printed at all: the
 *   folder is named in JSON, to open by hand. A pasted command must never run anything else.
 */
export type FolderStep =
  | { readonly kind: 'here' }
  | { readonly kind: 'cd'; readonly prefix: string; readonly quoted: boolean }
  | { readonly kind: 'open'; readonly note: string }

/**
 * The {@link FolderStep} from `cwd` to `directory`.
 *
 * @example
 * folderStep('C:/code/acme', 'C:/code')       // { kind: 'cd', prefix: 'cd ./acme; ', quoted: false }
 * folderStep('C:/code/acme', 'C:/code/acme')  // { kind: 'here' }
 */
export function folderStep(directory: string, cwd: string): FolderStep {
  const path = relative(cwd, directory)
  if (path === '') return { kind: 'here' }
  const word = shellWord(path)
  if (word === undefined) return { kind: 'open', note: `Open this folder first: ${jsonPath(path)}` }
  return { kind: 'cd', prefix: `cd ${word}; `, quoted: word.startsWith("'") }
}

/**
 * `command`, run in the project folder: `cd ./acme; npm run dev`, `npm run dev`, or (a folder no
 * shell quoting keeps literal) `Open this folder first: "…", then run: npm run dev`. A quoted
 * folder says which shells the line is for, BEFORE the command (`In PowerShell or Git Bash: `):
 * single quotes work there and in macOS/Linux shells, not in cmd.exe. Nothing ever follows the
 * command, so pasting from the `cd` on runs only `cd` and the command.
 *
 * @example
 * commandIn('C:/code/my app', 'C:/code', 'npm run dev') // "In PowerShell or Git Bash: cd './my app'; npm run dev"
 */
export function commandIn(directory: string, cwd: string, command: string): string {
  return stepThen(folderStep(directory, cwd), command)
}

/**
 * `command` after `cd <path>` (`path` relative to where the user is, or absolute), by the same
 * rules as {@link commandIn}: for a summary that knows the folder's name but not where the user is.
 *
 * @example
 * commandAfterCd('3d', 'npm run dev') // 'cd ./3d; npm run dev'
 */
export function commandAfterCd(path: string, command: string): string {
  const word = shellWord(path)
  return stepThen(
    word === undefined
      ? { kind: 'open', note: `Open this folder first: ${jsonPath(path)}` }
      : { kind: 'cd', prefix: `cd ${word}; `, quoted: word.startsWith("'") },
    command,
  )
}

/** `command` after `step`. */
function stepThen(step: FolderStep, command: string): string {
  if (step.kind === 'here') return command
  if (step.kind === 'open') return `${step.note}, then run: ${command}`
  return `${step.quoted ? 'In PowerShell or Git Bash: ' : ''}${step.prefix}${command}`
}

/**
 * A path made only of characters no shell treats specially: printed bare. No `,` (PowerShell
 * makes an array of `a,b`) and no `@` (PowerShell splatting).
 */
const PLAIN = /^[\p{L}\p{N}._/:+=-]+$/u
/** An absolute path: `/…`, `//server/share/…` or a Windows drive `C:/…`. */
const ABSOLUTE = /^(?:\/|[A-Za-z]:\/)/
/**
 * Characters no single quoting keeps literal in every shell the line is for: `'` and the
 * typographic single quotes (PowerShell treats U+2018–U+201B as quotes), the typographic double
 * quotes, C0/C1 controls (ESC, CR, LF…), line and paragraph separators (U+2028, U+2029), and
 * bidi controls and marks (U+061C, U+200E, U+200F, U+202A–U+202E, U+2066–U+2069: they reorder
 * what the reader sees).
 */
const UNQUOTABLE =
  // biome-ignore lint/suspicious/noControlCharactersInRegex: refusing control characters is the point
  /['\u2018-\u201e\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]/

/**
 * A path as ONE shell word for PowerShell, Git Bash and POSIX shells, or `undefined` when no
 * quoting is literal in all of them. Forward slashes (a backslash is an escape in POSIX shells;
 * Windows takes `/`). A relative path always starts with `./` (or `../`): PowerShell reads a bare
 * `3d`, `1kb`, `0x10` or `1e3` as a number, and a leading `-` would be an option. Bare when every
 * character is plain; otherwise single quotes, which keep `$`, backticks, `!`, `;`, `,`, `@` and
 * spaces literal in every one of those shells (double quotes do not).
 *
 * @example
 * shellWord('apps\\acme')        // './apps/acme'
 * shellWord('dir with spaces')  // "'./dir with spaces'"
 * shellWord("it's $(x)")        // undefined
 */
export function shellWord(path: string): string | undefined {
  let slashed = path.replaceAll('\\', '/')
  if (UNQUOTABLE.test(slashed)) return undefined
  if (
    !ABSOLUTE.test(slashed) &&
    !slashed.startsWith('./') &&
    !slashed.startsWith('../') &&
    slashed !== '..' &&
    slashed !== '.'
  )
    slashed = `./${slashed}`
  return PLAIN.test(slashed) ? slashed : `'${slashed}'`
}

/**
 * A path in JSON (forward slashes), with C1, bidi and line-separator characters escaped too (JSON
 * keeps those raw): how a folder no shell quoting keeps literal is named.
 *
 * @example
 * jsonPath('C:\\code\\a"b') // '"C:/code/a\\"b"'
 */
export function jsonPath(path: string): string {
  return JSON.stringify(path.replaceAll('\\', '/')).replace(
    /[\u007f-\u009f\u061c\u200e\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g,
    (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`,
  )
}
