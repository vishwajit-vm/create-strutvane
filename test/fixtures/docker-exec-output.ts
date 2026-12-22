/**
 * Docker's own output when setup's `docker compose -p <name> --env-file .env -f
 * docker/compose.yaml exec -T app node strut migrate --seed` never reaches the framework.
 *
 * Captured 2026-12-23 on Windows with Docker Engine 29.8.2 and Docker Compose v5.5.1
 * (`DOCKER_CLI_HINTS=false`, as setup spawns it), against a throw-away Compose project with one
 * `app` service, removed afterwards. What Compose v5 really says:
 *
 * - a stopped container, one never started, and an unknown service all print the same line,
 *   `service "<name>" is not running` (exit 1). Compose v5 does not even read the compose file
 *   for `exec`: a missing or invalid file gave that same line too;
 * - an engine that does not answer: `failed to connect to the docker API at …` (captured by
 *   pointing `DOCKER_HOST` at a named pipe that does not exist, so the running engine was never
 *   touched);
 * - Compose refusing its own input: a missing `--env-file`, an invalid project name;
 * - the container lacking the program: `OCI runtime exec failed: …` (exit 127).
 *
 * Redacted: the env-file path (now `C:\projects\acme\.env`; the capture named a `.env.missing`
 * in a temporary folder), the project name
 * (now `acme-3fa91c`) and the pipe name (now Docker Desktop's own `dockerDesktopLinuxEngine`).
 *
 * The DERIVED entries were not captured: older Compose 2 releases' wording, from their source
 * and changelogs, kept so the classifier still knows them. Each says so.
 *
 * `test/command-failure-docker.test.ts` reads them.
 */
import type { CapturedRun } from './framework-output.ts'

const EXEC =
  'docker compose -p acme-3fa91c --env-file .env -f docker/compose.yaml exec -T app node strut migrate --seed'

/** The app container exists but is stopped (`docker compose stop app`). */
export const EXEC_CONTAINER_STOPPED: CapturedRun = {
  command: EXEC,
  code: 1,
  output: 'service "app" is not running\n',
}

/** The project's containers were never started (or were removed with `down`). */
export const EXEC_NEVER_STARTED: CapturedRun = {
  command: EXEC,
  code: 1,
  output: 'service "app" is not running\n',
}

/** A service name the project does not have (`exec -T apps …`): Compose v5 says "not running". */
export const EXEC_MISSING_SERVICE: CapturedRun = {
  command: EXEC.replace(' app ', ' apps '),
  code: 1,
  output: 'service "apps" is not running\n',
}

/** DERIVED, not captured: an unknown service on older Compose 2 releases. */
export const EXEC_MISSING_SERVICE_COMPOSE_2: CapturedRun = {
  command: EXEC.replace(' app ', ' apps '),
  code: 1,
  output: 'no such service: apps\n',
}

/** The Docker engine does not answer (Docker Desktop quit). */
export const EXEC_ENGINE_DOWN: CapturedRun = {
  command: EXEC,
  code: 1,
  output:
    'failed to connect to the docker API at npipe:////./pipe/dockerDesktopLinuxEngine; check if the path is correct and if the daemon is running: open //./pipe/dockerDesktopLinuxEngine: The system cannot find the file specified.\n',
}

/** DERIVED, not captured: the same on Linux/macOS with an older docker CLI. */
export const EXEC_ENGINE_DOWN_UNIX: CapturedRun = {
  command: EXEC,
  code: 1,
  output:
    'Cannot connect to the Docker daemon at unix:///var/run/docker.sock. Is the docker daemon running?\n',
}

/** DERIVED, not captured: the same on Windows with an older docker CLI. */
export const EXEC_ENGINE_DOWN_WINDOWS_OLD: CapturedRun = {
  command: EXEC,
  code: 1,
  output:
    'error during connect: this error may indicate that the docker daemon is not running: Get "http://%2F%2F.%2Fpipe%2FdockerDesktopLinuxEngine/v1.47/containers/json": open //./pipe/dockerDesktopLinuxEngine: The system cannot find the file specified.\n',
}

/** `--env-file .env` names a file that is not there (the project's `.env` was removed). */
export const EXEC_ENV_FILE_MISSING: CapturedRun = {
  command: EXEC,
  code: 1,
  output: "couldn't find env file: C:\\projects\\acme\\.env\n",
}

/** `COMPOSE_PROJECT_NAME` edited into a name Compose refuses. */
export const EXEC_BAD_PROJECT_NAME: CapturedRun = {
  command: EXEC.replace('acme-3fa91c', 'Bad_Name'),
  code: 1,
  output:
    'invalid project name "Bad_Name": must consist only of lowercase alphanumeric characters, hyphens, and underscores as well as start with a letter or number\n',
}

/** The container has no `node` (a wrong image in the compose file). */
export const EXEC_NO_NODE: CapturedRun = {
  command: EXEC,
  code: 127,
  output:
    'OCI runtime exec failed: exec failed: unable to start container process: exec: "node": executable file not found in $PATH\n',
}
