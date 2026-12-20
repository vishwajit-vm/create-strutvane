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
- **B-23 rest**: `shellWord` / `folderStep` / `commandIn` (project-target.ts): forward slashes;
  bare only for `[\p{L}\p{N}._/:+,=@-]` (a leading `-` gets `./`); anything else in single
  quotes (never double), and the line says "(PowerShell or Git Bash)"; a folder name with a
  straight or typographic quote, a C0/C1 control or a bidi control gets NO runnable `cd`: "Open
  this folder first: <JSON path>, then run: …". Used by the Ready box, the unfinished box, the
  outro (`inProject`, finish.ts) and runner.ts' "same error again" hint (`doctorIn`).
- **Ready box token line** (`tokenLine`, finish.ts): `node strut auth:token:create <admin> --name
  "CI"` (+ `--team <slug>` with teams) whenever sign-in and API tokens are on (both stacks).
  `auth:token:create/list/revoke` added to test/fixtures/framework-commands.ts (auth v0.5.3).
- **Versions**: `FRAMEWORK_RANGE` `^0.5.7`, `AUTH_RANGE` `^0.5.4`, `UI_RANGE` `^0.5.0` for ui and
  both designs, `CORE_RANGES` per package (project.ts `rangeOf`), `FRAMEWORK_VERSION` 0.5.7,
  `MINIMUM_VERSIONS` framework 0.5.7 / auth 0.5.4. Checked 2026-12-20: `npm view
  @strutvane/framework dist-tags.latest` = 0.5.7 (gitHead 6e21c65), auth 0.5.4 (gitHead bf16657;
  same CLI commands as 0.5.3), ui and designs 0.5.0. Skeleton: vendored = skeleton main 6e60400,
  unchanged (no re-vendor needed).
- **APP_REQUIRE_HTTPS** (framework 0.5.7): documented commented out in `.env.example` and `.env`,
  right below `TRUST_PROXY` (`commentedOut` EnvVar, templates/env.ts; skipped when the skeleton
  already has the key): "When set, production refuses to start with an APP_URL that is not https
  (framework 0.5.7+; 0.6 makes that the default)." Checked by `FRAMEWORK_DOCUMENTED_KEYS`
  (test/fixtures/framework-env-keys.ts, test/env-keys.test.ts).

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

- **Security review of PR #24 (coordinator, 2026-12-20; details in the hub's private findings
  file)**: all five items fixed, each with tests and its own commit:
  1. the `cd` line (above, B-23): 7b47dbc; tests in acceptance-0-5-5 / acceptance-1215;
  2. `printable` / `printableLine` (src/printable.ts): escape sequences, C0/C1 and bidi controls
     removed from every failure's message, hint and details (once, in `failed()`), from
     `lastLines` and from the `security:check` warning: 59f4933; test/printable.test.ts;
  3. SQL statements for a missing right: `data.grants` when the envelope has them (each exactly
     one statement), else `hintStatements`, quote-aware (`'…'`, `"…"`, backticks, doubled quotes);
     any statement that does not end cleanly → no statements, only the hint: eb9bdc0;
     test/hint-statements.test.ts. Framework 0.5.6/0.5.7 send no `data.grants`:
     strutvane-framework#59 asks for them;
  4. `readEnvelope`: last envelope-shaped block, boolean `ok`, error only when `ok === false`,
     string fields only (a non-object error is `{}`, never "no error"): 6785d74;
     test/envelope.test.ts;
  5. `commandEmail` (finish.ts): SEED_ADMIN_EMAIL re-checked with `isEmail` before the
     `auth:token:create` / `auth:user:password` lines, else `<email>`; `humanReport` takes the
     framework's own final report (the last `error` line with a hint): 174e0c8.

- **Re-review of ad1884a (coordinator, 2026-12-20): approved, plus N1, N2, I1–I3, all in 96e8f4e**:
  N1 a relative cd path always starts with `./` or `../` (number-like names such as 3d, 1kb, 0x10,
  1e3 stay paths in PowerShell), `,` and `@` are quoted, and the name-only fallback
  (`commandAfterCd`) uses the same rule; N2 "In PowerShell or Git Bash: " comes before the command,
  nothing follows it; I1 U+061C, U+200E/F, U+2028/9 refused in a cd and removed by `printable`;
  I2 `runSafely` errors and Docker "made in" folders through `printableLine`; I3 only
  `GRANT … TO …` / `ALTER TABLE … OWNER TO …` (keywords outside quotes) are shown as SQL, and
  `isEmail` refuses a leading `-`. Tests in acceptance-0-5-5, acceptance-1215, printable,
  hint-statements, docker-leftovers, recovery-and-resume.

## Not done (later)
- The skeleton's own `.env.example` should document `APP_REQUIRE_HTTPS` too (the installer adds
  it meanwhile and skips it once the skeleton has it).
- auth 0.5.4's opt-in `generatedResources: 'role-map'` (config/auth.ts) is not offered or
  documented by the installer; a later release could (after `node strut permissions`).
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

Third gate after the security-review fixes and the 0.5.7 / 0.5.4 ranges, on fe612f5
(agent-reported): `npm ci` + `npm run ci` exit 0.
- 41 files passed, 2 skipped (the same opt-in suites).
- 780 tests passed, 8 skipped.
- Coverage 94.54 / 88.51 / 95.35 / 95.26; build OK.
- Docker was up and the run took 474 s, with the same skip count, so docker.e2e and own-server.e2e ran for real (inferred).

Fourth gate after the re-review items, on 737ac6e (agent-reported): `npm ci` + `npm run ci` exit 1. The cause was Docker, not the change:
- 38 files passed, 3 failed, 2 skipped. 780 tests passed, 3 failed, 14 skipped. Run time 1,747 s under load.
- docker.e2e (MySQL, PostgreSQL) and own-server.e2e: Docker refused to create networks ("all predefined address pools have been fully subnetted"). Nine orphaned `s13-*` compose stacks from interrupted docker.e2e runs (created 20:42, 21:10 and 21:20 IST, still up) hold the pools. Their owner is not certain, so I left them alone for the coordinator to decide.
- command-failure.test.ts "(a)…(d)" timed out at 120 s under that load. Re-run alone through the slot runner: 16 / 16 passed in 3.6 s.
- Needs a re-run of the gate once the networks are freed.
