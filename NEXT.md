# fix/0.5.5-acceptance: create-strutvane 0.5.5 (2026-12-20)

Branch off `origin/main` 1c4261e (0.5.4, PR #23). The installer side of the 2026-12-15 acceptance
items that needed framework 0.5.6 and auth 0.5.3 (hub
`packages/_work/_acceptance/ACCEPTANCE-2026-12-15-nodocker-api-teams.md`). Tests:
`test/acceptance-0-5-5.test.ts` unless noted.

## Done
- **B-14 (installer half)**: framework 0.5.6+ reports a login without rights as
  `database_permission_denied` (exit 5; `--json`: `data.{code,message,hint}`; human: `error
  <message>` + `  → <hint>`). `frameworkDenial` (own-server-check.ts) reads both;
  `frameworkPermissionFailure` (database-rights.ts) shows its message, the statements from the hint
  one per line, the hint, a test-database note and `Do that, then run: npm run setup` (or "choose
  Retry" with a terminal). Used first by the database step (`migrate:status --json`) and the
  migrate step (`migrate --seed`); the 0.5.4 driver-message path (`permissionFailure`, which
  proposes `ALTER DATABASE … OWNER TO <login>`) stays only as the fallback for older output.
  Why the framework wins: it never offers the app's runtime role CREATE/ownership (ADR-0007 rule 4).
- **B-18 (installer part)**: `apiConfigComment` (app-files.ts): `VITE_API_URL` only with a UI (and
  where to set it), the token command when tokens are on, the "no command" note only for old
  no-sign-in projects.
- **B-23 rest**: `shellPath` (project-target.ts): forward slashes, double quotes for spaces and
  separators, single quotes for `$`, backtick, `!`. `cdCommand` uses it for every form (name, `.`,
  `--resume` relative/nested/absolute, other drive); runner.ts' "same error again" hint quotes the
  folder (it was unquoted).
- **Ready box token line** (`tokenLine`, finish.ts): `node strut auth:token:create <admin> --name
  "CI"` (+ `--team <slug>` with teams) whenever sign-in and API tokens are on (both stacks).
  `auth:token:create/list/revoke` added to test/fixtures/framework-commands.ts (auth v0.5.3).
- **Versions**: `FRAMEWORK_RANGE` `^0.5.6`, `AUTH_RANGE` `^0.5.3`, new `UI_RANGE` `^0.5.0` for ui
  and both designs, `CORE_RANGES` per package (project.ts `rangeOf`), `FRAMEWORK_VERSION` 0.5.6,
  `MINIMUM_VERSIONS` framework 0.5.6 / auth 0.5.3. Checked 2026-12-20: `npm view
  @strutvane/framework dist-tags.latest` = 0.5.6 (0.5.7 is staged, NOT on npm), auth 0.5.3, ui and
  designs 0.5.0. Skeleton: vendored = skeleton main 6e60400, unchanged (no re-vendor needed).

- **Exit codes (coordinator request)**: checked against the real framework 0.5.6 (an app generated
  by this branch, PostgreSQL 17 container `inst055-pg`, since removed): server down → exit 1
  `internal_error` "connect ECONNREFUSED"; wrong password → exit 1 `internal_error` "password
  authentication failed"; invalid `.env` → exit 3 `env_invalid`; a migration the replay refuses →
  exit 3 `replay_failed`; a migration the database refuses → exit 1 `migration_failed`; no rights
  → exit 5 `database_permission_denied`. Exit 3 was read as "unreachable" before: wrong.
  `src/steps/command-failure.ts` (`commandFailure`) gives the cause from the `--json` code first,
  then the human output's shape; the migrate step (`migrateFailure`) and the database step's
  fallback use it; unknown causes show the framework's own message and hint. Real outputs:
  `test/fixtures/framework-output.ts`; tests: `test/command-failure.test.ts`.

## Not done (later)
- **APP_REQUIRE_HTTPS** in the generated `.env.example`: only once framework 0.5.7 (which has it)
  is on npm; then raise `FRAMEWORK_RANGE`/`MINIMUM_VERSIONS` to 0.5.7 and document the key
  (`templates/env.ts`, and `test/fixtures/framework-env-keys.ts`).
- Skeleton side of B-18: the vendored `bootstrap/app.ts` comment names `VITE_API_URL` in API-only
  apps too: strutvane-skeleton#20; then `npm run vendor:skeleton` from skeleton main here.

## How to verify
`npm ci && npm run ci` (Docker running → docker.e2e and own-server.e2e run for real).
`npx vitest run test/acceptance-0-5-5.test.ts` for the new behaviour.

## Gate
2026-12-20, Windows, one run through the slot runner (agent-reported): `npm ci` + `npm run ci` on
c126422: exit 0. 37 files passed / 2 skipped (opt-in auth-features.e2e, framework-integration),
735 tests passed / 8 skipped, coverage 94.26 / 87.99 / 95.17 / 95.04, build OK. Docker was up and
the run took 544 s, so docker.e2e and own-server.e2e ran for real (inferred from the duration and
the skip count; the default reporter does not list files). PR #24 (not merged).

Second gate after the exit-code work, on 1500745 (agent-reported): `npm ci` + `npm run ci` exit 0.
- 38 files passed, 2 skipped (the same opt-in suites as before).
- 749 tests passed, 8 skipped.
- Coverage 94.37 / 87.97 / 95.23 / 95.15; build OK.
- Docker was up and the run took 372 s. The skip count is the same as in the first run, so docker.e2e and own-server.e2e ran for real (inferred).
