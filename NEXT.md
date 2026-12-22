# fix/setup-failures-25: MySQL/MariaDB and Docker-mode setup failures, from real output (issue #25)

Branch off `origin/main` 60b08dc. Patch changeset `.changeset/setup-failures-mysql-docker.md`
(no `changeset version`: the coordinator versions and merges).

## Why
create-strutvane#24 named a failed `node strut migrate` / `migrate:status --json` by its cause,
but its fixtures came only from PostgreSQL, and Docker mode (`docker compose exec -T app …`) could
fail before the framework ran at all, leaving Docker's line shown as an unexplained failure.

## Done
- `test/fixtures/framework-output-mysql.ts`: CAPTURED 2026-12-23, framework 0.5.7 + auth 0.5.6,
  from an app this installer generated (`--db mysql --no-docker`), against throw-away
  `mysql:8.4` (8.4.13) and `mariadb:11` (11.8.10) containers (removed with their volumes): server
  down, wrong password, no rights on the database (1044), SELECT only (1142), a refused migration
  (`migration_failed` human and `--json`, then `migration_interrupted` on a second run). Both
  engines print the same shapes. `HOST_NOT_FOUND` (`getaddrinfo ENOTFOUND`) was captured on the
  host with an unresolvable DB_HOST, renamed to `db`: a stand-in for a stopped db service inside
  the compose network, not captured inside a container. Redacted: client address, limited users.
- `test/fixtures/docker-exec-output.ts`: CAPTURED with Docker Engine 29.8.2 / Compose v5.5.1 (a
  throw-away one-service project, removed): stopped container, never started, unknown service (all
  `service "<name>" is not running`; Compose v5 does not read the file for `exec`, so a missing or
  broken compose file says the same), engine down (`DOCKER_HOST` at a missing pipe), missing env
  file, invalid project name, `OCI runtime exec failed` (exit 127). DERIVED (not captured): older
  Compose 2 `no such service:`, `Cannot connect to the Docker daemon at …`, `error during connect:`.
- `src/steps/command-failure.ts`: causes `container-not-running`, `docker-engine`, `docker`, only
  when the output has no framework report and only by a whole line in Docker's exact shape;
  `migration_interrupted` counts as a failed run.
- `src/steps/migrate.ts`: says each Docker cause with its fix (`node strut services:up`, start
  Docker Desktop); all `command-failed` (not `docker-stopped`, whose recovery offers switching to
  your own server/SQLite, which cannot work after the container installed the dependencies).
- Tests: `test/command-failure-mysql.test.ts`, `test/command-failure-docker.test.ts` (classifier
  per fixture, migrate and database steps end to end with the fake programs, fall-backs to the
  framework's own words, and "the framework's report wins over a quoted Docker line").

## How to verify
`npm ci && npm run ci`. Just these: `npx vitest run test/command-failure*.test.ts`.

## Gate (2026-12-23, Windows; NOT green yet: run it again on a quiet computer)
- Targeted: `npx vitest run test/command-failure.test.ts test/command-failure-mysql.test.ts` 41 passed;
  `test/command-failure-docker.test.ts` 11 passed (agent-reported).
- `npm run ci` run 1: lint and typecheck green; `docker.e2e` 3 failed when Docker Desktop stopped
  answering mid-run (every docker call then hung or returned HTTP 500; it was not restarted: it is
  shared). Stopped after 25 min.
- Run 2: `e2e.test.ts` (SQLite, no Docker) 3 tests timed out (136 to 221 s each) with about 54
  node processes from other sessions on the computer; stopped on that first failure.
- Run 3 (02:45 to 03:25 IST): lint and typecheck green; 42 files passed, 847 tests passed, 18 skipped, type errors none; 2 files failed only in their setup hooks (docker.e2e, stack-cleanup.e2e: "Hook timed out in 180000ms") because Docker Desktop still did not answer. No test of this change failed.
- Docker leftovers to check once Docker answers: run 1's interrupted docker.e2e stacks carry the
  `strutvane.test=create-strutvane` label; the global setup's sweep removes them after 6 hours.
