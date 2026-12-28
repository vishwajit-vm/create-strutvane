/**
 * Write the generated project to disk, all or nothing.
 *
 * Failure scenarios and what happens:
 * - **The folder exists and is not empty (or is a file):** refused before anything is written.
 *   Existing files are never overwritten or deleted.
 * - **Writing fails halfway** (disk full, permissions, antivirus lock): everything this run wrote
 *   is removed again; the folder is deleted if this run created it, or emptied if it was empty.
 *
 * @module
 */
import { existsSync, readdirSync, statSync } from 'node:fs'
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import type { GeneratedFile } from './templates/app-files.ts'

/** The target folder cannot be used. The message says why and what to do. */
export class TargetNotEmptyError extends Error {
  readonly directory: string

  /** @param directory - the folder that was refused */
  constructor(directory: string, reason: string) {
    super(reason)
    this.name = 'TargetNotEmptyError'
    this.directory = directory
  }
}

/**
 * Entries a folder may already hold and still count as empty: a repository made first
 * (`git init`, or a cloned empty repository), as Vite and `laravel new` allow (acceptance B-22).
 * The git step then makes the first commit in it.
 */
const ALLOWED_ENTRIES: ReadonlySet<string> = new Set(['.git'])

/** The entries of a folder that make it "not empty" (everything but {@link ALLOWED_ENTRIES}). */
function blockingEntries(directory: string): string[] {
  return readdirSync(directory).filter((entry) => !ALLOWED_ENTRIES.has(entry))
}

/**
 * Why a folder cannot hold a new project, or `undefined` when it can (missing, empty, or holding
 * only `.git`). Synchronous so the name question can validate as the user types.
 *
 * @example
 * targetProblem('C:/code/my-app') // undefined when the folder does not exist yet
 */
export function targetProblem(directory: string): string | undefined {
  if (!existsSync(directory)) return undefined
  if (!statSync(directory).isDirectory()) {
    return `${directory} exists and is a file. Choose another name.`
  }
  if (blockingEntries(directory).length > 0) {
    return `${directory} already exists and is not empty. Choose another name (nothing is ever overwritten).`
  }
  return undefined
}

/**
 * Writes one file. Injectable so tests can make the disk fail halfway. `executable` asks for mode
 * 0o755 (`strut.js`, so `./strut` works on macOS and Linux).
 */
export type FileWriter = (path: string, content: string, executable?: boolean) => Promise<void>

/**
 * Files that may hold a secret from the moment they exist: `.env` gets a typed database password
 * or URL in the files step, before the secrets step runs (and could be interrupted).
 */
const isSecretFile = (path: string): boolean => {
  const name = basename(path)
  return name.startsWith('.env') && name !== '.env.example'
}

/**
 * The real writer: creates parent folders, writes UTF-8 with `\n` line endings as generated.
 * Secret files are created owner-only (0600) on macOS and Linux right away, not only later by the
 * secrets step; Windows ignores the mode (the user profile's ACL protects the folder there).
 */
const diskWriter: FileWriter = async (path, content, executable = false) => {
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, content, {
    encoding: 'utf8',
    flag: 'wx',
    mode: isSecretFile(path) ? 0o600 : executable ? 0o755 : 0o666,
  }) // wx: never overwrite
}

/**
 * Write every file into `directory`, rolling back completely on any failure.
 * Throws {@link TargetNotEmptyError} before writing when the folder is not usable.
 *
 * @example
 * await writeProjectFiles('C:/code/my-app', renderProject(options))
 */
export async function writeProjectFiles(
  directory: string,
  files: readonly GeneratedFile[],
  write: FileWriter = diskWriter,
): Promise<void> {
  const problem = targetProblem(directory)
  if (problem !== undefined) throw new TargetNotEmptyError(directory, problem)
  const existed = existsSync(directory)
  const kept = existed ? readdirSync(directory) : []
  await mkdir(directory, { recursive: true })
  try {
    for (const file of files)
      await write(join(directory, file.path), file.content, file.executable === true)
  } catch (error) {
    await rollBack(directory, existed, kept)
    throw error
  }
}

/**
 * Write a few files into an existing project (a fresh clone's missing `.env`, say). Never
 * overwrites: a file that appeared in the meantime makes the write fail instead.
 *
 * @example
 * await writeLocalFiles('C:/code/my-app', [{ path: '.env', content }])
 */
export async function writeLocalFiles(
  directory: string,
  files: readonly GeneratedFile[],
  write: FileWriter = diskWriter,
): Promise<void> {
  for (const file of files) await write(join(directory, file.path), file.content)
}

/**
 * Put the folder back the way it was: removed if we created it; otherwise only what this run
 * added is removed, so an entry that was there before (a `.git` repository) always stays.
 */
async function rollBack(
  directory: string,
  existed: boolean,
  kept: readonly string[],
): Promise<void> {
  if (!existed) {
    await rm(directory, { recursive: true, force: true })
    return
  }
  for (const entry of await readdir(directory)) {
    if (!kept.includes(entry)) await rm(join(directory, entry), { recursive: true, force: true })
  }
}
