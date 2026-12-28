/**
 * Docker Compose helpers shared by the Docker-mode steps.
 *
 * Every call passes `-p <project>` (from `.env`), `--env-file .env` and `-f docker/compose.yaml`,
 * and runs in the project folder, so the installer can only ever touch this project's containers
 * and volumes, never another app's.
 *
 * @module
 */
import { setEnvValue } from '../env-file.ts'
import { COMPOSE_NAME_PATTERN, newComposeName } from '../names.ts'
import type { CommandResult } from '../spawn.ts'
import { envValue, readEnvFile, writeEnvFile } from './env-io.ts'
import type { StepContext } from './types.ts'

/**
 * This project's Docker Compose name: `COMPOSE_PROJECT_NAME` from `.env`. When `.env` has none,
 * a new random one ({@link newComposeName}) is written there once, so every later call (and
 * `strut.js`) uses the same name. Never derived from the folder: a new project at a moved
 * project's old path would otherwise get that project's name, and its data.
 *
 * @example
 * composeName(context) // 'my-app-3fa91c'
 */
export function composeName(context: StepContext): string {
  const stored = envValue(context.directory, 'COMPOSE_PROJECT_NAME')
  if (stored !== undefined && stored !== '') return stored
  const fresh = newComposeName(context.options.name)
  writeEnvFile(
    context.directory,
    '.env',
    setEnvValue(readEnvFile(context.directory), 'COMPOSE_PROJECT_NAME', fresh),
  )
  return fresh
}

/**
 * Why a Compose name cannot be used, or `undefined` when it can: lowercase letters, digits and
 * `-`, starting with a letter or digit ({@link COMPOSE_NAME_PATTERN}; `strut.js` checks the same).
 *
 * @example
 * composeNameProblem('My_App') // 'COMPOSE_PROJECT_NAME in .env is "My_App": ...'
 */
export function composeNameProblem(project: string): string | undefined {
  if (COMPOSE_NAME_PATTERN.test(project)) return undefined
  return `COMPOSE_PROJECT_NAME in .env is "${project}": use lowercase letters, digits and "-" only, starting with a letter or digit (for example ${newComposeName(project)}).`
}

/**
 * The `docker compose` arguments for this project.
 *
 * @example
 * composeArgs(context, 'up', '-d') // ['compose', '-p', 'my-app', '--env-file', '.env', '-f', 'docker/compose.yaml', 'up', '-d']
 */
export function composeArgs(context: StepContext, ...rest: string[]): string[] {
  const project = composeName(context)
  return ['compose', '-p', project, '--env-file', '.env', '-f', 'docker/compose.yaml', ...rest]
}

/** Extra settings for {@link compose}. */
export interface ComposeSettings {
  /** Environment variables for the docker CLI (forwarded into the container with `-e NAME`). */
  readonly env?: Readonly<Record<string, string>>
  /** Values hidden in the log. */
  readonly redact?: readonly string[]
}

/**
 * Run `docker compose <args>` for this project, logged.
 *
 * @example
 * await compose(context, ['up', '-d', '--wait'])
 */
export function compose(
  context: StepContext,
  args: readonly string[],
  settings: ComposeSettings = {},
): Promise<CommandResult> {
  return context.spawn({
    command: context.dockerCommand,
    args: composeArgs(context, ...args),
    cwd: context.directory,
    logFile: context.logFile,
    ...(settings.env === undefined ? {} : { env: settings.env }),
    ...(settings.redact === undefined ? {} : { redact: settings.redact }),
  })
}

/**
 * Run a command inside the running app container: `docker compose exec -T app <command...>`.
 * `-T`: no terminal, because the output is captured into the setup log.
 *
 * @example
 * await execInApp(context, ['npm', 'ci', '--ignore-scripts'])
 */
export function execInApp(
  context: StepContext,
  command: readonly string[],
  settings: ComposeSettings & { readonly user?: string } = {},
): Promise<CommandResult> {
  const forwarded = Object.keys(settings.env ?? {}).flatMap((name) => ['-e', name]) // values stay off argv
  const user = settings.user === undefined ? [] : ['-u', settings.user]
  return compose(context, ['exec', '-T', ...user, ...forwarded, 'app', ...command], settings)
}
