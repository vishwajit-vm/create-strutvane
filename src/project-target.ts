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
 * The `cd` a summary prints before `npm run …`: the project folder relative to where the user
 * is, or nothing when they are in it already (created with `.`, or a teammate's `npm run setup`
 * in a clone whose folder has another name; acceptance B-23).
 *
 * @example
 * cdCommand('C:/code/acme', 'C:/code')       // 'cd acme; '
 * cdCommand('C:/code/acme', 'C:/code/acme')  // ''
 */
export function cdCommand(directory: string, cwd: string): string {
  const path = relative(cwd, directory)
  if (path === '') return ''
  return /[\s'"`$;&|<>()]/.test(path) ? `cd "${path}"; ` : `cd ${path}; `
}
