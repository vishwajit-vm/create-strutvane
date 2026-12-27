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

## Gate: GREEN 3x in a row (2026-12-27, Windows, Docker Desktop answering again)
`npm ci`, then `npm run ci` (lint, typecheck, tests + coverage, build), Docker e2e suites
included (docker.e2e, stack-cleanup.e2e, own-server.e2e ran; auth-features.e2e and
framework-integration are opt-in and skipped):
- 21:21 run: 1 failed, 855 passed: docker.e2e SQLite timed out in `npm install` after the
  containers took 9 min 17 s to become healthy (load: other agents' gates plus my own capture
  work for #28). Not a defect of this change; count restarted, timeouts unchanged.
- Run 1 (22:07): 45 files passed, 2 skipped; 856 passed, 9 skipped; coverage 94.58 / 88.61 /
  95.39 / 95.33; build OK. 1569 s.
- Run 2: same counts; 94.55 / 88.61 / 95.39 / 95.33. 1498 s.
- Run 3: same counts and coverage. 1435 s.

The 2026-12-23 attempts (Docker Desktop hung) are superseded by the runs above.

## Next
- The coordinator re-runs the gate, versions and merges (#29); then #28 (`fix/framework-058-codes-28`,
  stacked on this branch) follows.
- Docker: every stack of these runs was removed by the suites' own teardown, and the global
  setup's sweep removed the two labelled networks the 23 Dec runs left. Unlabelled `s13-*_default`
  networks from older test versions (5, 7 and 14 Dec) remain; the sweep never touches unlabelled
  resources.
