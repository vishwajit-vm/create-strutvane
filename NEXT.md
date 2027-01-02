# chore/core-train-0.8: new apps start on framework 0.8 and Strata (2027-01-02)

Branch off `origin/main` 9f3bdc8. PR to `main`, **not merged** (held until auth 0.5.11 and ui 0.6.3
are live and the catalogue is rebuilt). Supersedes #56 (0.6 train) and #33 (Strata default).

- **Done:** `version.ts` framework `^0.8.0` / `FRAMEWORK_VERSION` 0.8.0, auth `^0.5.11`, ui `^0.6.3`,
  `DESIGN_RANGES` (strata `^0.5.3`, crisp `^0.5.2`, vivid `^0.6.0`), `MINIMUM_VERSIONS` derived from
  the floors. Strata default from #33 (`DESIGNS`, `DEFAULT_DESIGN`). Skeleton vendored from
  strutvane-skeleton#45 head 9622146 (skeleton 0.4.0). `APP_REQUIRE_HTTPS` fallback uses 0.6
  semantics. Env-key and command fixtures know framework 0.8 (`DB_SERVER_PUBLIC_KEY`,
  `DB_ALLOW_PUBLIC_KEY_RETRIEVAL`, `storage:unlink`). Minor changeset.
- **2027-01-02 update:** auth 0.5.11 and ui 0.6.3 are live; skeleton#45 merged (5534f39) and
  re-vendored here (40dd2a7). **Blocked on the catalogue rebuild:** the hub tool (on unmerged hub
  branches `catalogue/1229-released-addons` / `catalogue/1229-strata`, hub#107/#118) fails closed
  against live npm: (1) the hub `source.json` still lists form-builder, translations and workflows as
  planned (all released 0.1.3, categories differ from the source); (2) notification-channels 0.1.4
  publishes category `communication`, which is not a hub category; (3) every workflows release
  (0.1.0-0.1.3) publishes a description over 60 characters and an invalid `tags[1]`. With (1) and
  (2) patched locally only (3) remains: it needs a workflows release. Until a catalogue builds,
  driver-peers passes but the catalogue-dependent tests stay red.
- **Expected red until releases (before 2027-01-02):** `driver-peers` (auth `^0.5.11` 404) and 23 catalogue-dependent
  tests (the snapshot has no add-on that accepts framework 0.8).
- **Before merging:** (1) `npm view @strutvane/auth version` / `ui version`: adjust floors if not
  0.5.11 / 0.6.3; (2) rebuild `src/data/catalogue.json` with the hub catalogue tool once the
  widened add-ons are live; (3) re-vendor from skeleton#45's MERGE commit:
  `npm run vendor:skeleton -- --ref <merge sha>`; (4) `npm ci && npm run ci` incl. the Docker e2e.

---

# fix/mysql-a01: new MySQL apps install and migrate (acceptance 2026-12-29 A-01, #39)

Branch off `origin/main` 58bf747. PR to `main`, not merged; merge after skeleton fix/mysql2-peer-a01.

- **Driver ranges:** `DRIVERS` (src/version.ts) is `mysql2 ^3.27.0`, `pg ^8.23.1` (was exact 3.24.6 /
  8.23.1; framework 0.5.9 peers `mysql2 >=3.27.0`). Type `DriverPackage { name, range }`.
- **Docker MySQL TLS:** `dockerSslMode()` (src/templates/env.ts): MySQL `require`, PostgreSQL
  `disable`, in .env and .env.example. The TSDoc gives the reasons and the rejected options
  (public key retrieval: MITM can recover the password and security:check fails it; pinned key:
  changes with every volume). Security review (agent, 2026-12-29): C (`require`) is the safest
  working default; Low: a production copy with `require` is accepted where `disable` was refused.
- **Vendored skeleton** 1134eac (skeleton fix/mysql2-peer-a01: driver ranges, daily log path
  skeleton#26; also brings skeleton main's #21/#17 template changes since 6e60400).
- **Tests:** `test/driver-peers.test.ts` (npm registry: written packages vs the newest core-train
  releases' peers; fails without the registry), env-and-templates (DRIVERS equal the vendored
  skeleton.json rules; Docker MySQL `require` in both files), generated-files.
- **Not done (own server):** a local MySQL 8 with a `caching_sha2_password` user and the default
  `DB_SSLMODE=prefer` (plaintext in Node) hits the same PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED; needs its
  own issue (loopback-only DB_ALLOW_PUBLIC_KEY_RETRIEVAL in .env, never in .env.example).
- **Verify:** `npm ci && npm run ci`; a real `--db mysql --docker` app (see the PR).

---

# fix/test-cleanup: the test suite leaves nothing behind (2026-12-15)

Branch off `origin/main` 3340c9c. Test-only change (test/** and vitest.config.ts), so no
changeset. Why: on the lead's computer the suite had left thousands of `cs-*`/`s13*` folders in
%TEMP% and Docker volumes from removed database containers.

## Done
- `test/support/run-hygiene.ts` (first `globalSetup`): each run gets its own temp root
  (`cs-run-XXXXXX`), `TMPDIR`/`TMP`/`TEMP` point at it before workers start, teardown removes it
  and FAILS the run if a test left anything inside (CI-checkable guard). Roots of killed runs are
  swept by the next run (owner pid gone). `onProcessExit()` = sync last-resort cleanup on exit and
  SIGINT/SIGTERM/SIGHUP. Tests: `test/run-hygiene.test.ts`.
- `test/support/docker-hygiene.ts`: `docker rm -fv`, labels `strutvane.test.suite=create-strutvane`
  + `strutvane.test.pid`, `trackContainer`, `sweepStaleContainers` (only this suite's label, only
  dead pids). Tests: `test/docker-hygiene.test.ts`.
- `test/helpers/fakes.ts` `tempFolder()` registers every folder and removes it in a file-level
  `afterAll` (default prefix `cs-`, was `s13-`).
- `docker.e2e.test.ts`: **bug found** — cleanup ran `compose -p <folder name> down -v`, but the
  installer names the Compose project `<folder name>-<random>` (`COMPOSE_PROJECT_NAME` in `.env`),
  so every Docker-mode run left its whole stack (app, db, mailpit + volumes) running. Now the
  name is read from `.env`. Compose projects `down -v` also on interrupt; production container
  `rm -fv` + label + tracked; built image removed also on interrupt; start-up sweep.
- `own-server.e2e.test.ts`: containers labelled, tracked, `rm -fv`, start-up sweep.
- Folders made while collecting a suite that may be fully skipped (no hooks run then) are now
  made lazily: `auth-features.e2e` root (beforeAll), `own-server.e2e` local packages (first use).
- All test names/prefixes moved from `s13-`/`s13own-` to `cs-`/`cs-own-` (one repo prefix).

## How to verify
`npm ci && npm run ci` — must exit 0; afterwards `ls $TEMP | grep '^cs-'` shows nothing new, and
no container labelled `strutvane.test.suite=create-strutvane` remains.

## Not done / next
- The same guard lives in the other repos as a hand-synced copy; strutvane-tooling could own it.

## 2026-12-28: merged `origin/main` efa03f0 (0.5.5 → issue #26 stack cleanup, #28 codes, dependabot)
- `main` already removes docker.e2e's stacks, containers, volumes, networks and images by label (issue #26:
  `test/global-setup.ts`, `helpers/test-stacks*.ts`). `test/docker.e2e.test.ts` now takes main's version; this branch's
  `support/docker-hygiene.ts` stays for `own-server.e2e.test.ts` (not covered by #26). The production container is
  removed with `rm -fv` (its anonymous volume).
- `vitest.config.ts`: `globalSetup: ['test/support/run-hygiene.ts', 'test/global-setup.ts']` (order matters).
  `test/global-setup.ts` reads the runs root at setup time (`join(tmpdir(), 'create-strutvane-e2e')`), because
  Vitest imports every global setup before running any, and removes the emptied runs root at teardown, so
  run-hygiene doesn't report it as a leak.
- Two leaks in main's new tests that run-hygiene caught (the first full gate after the merge failed on them, the second
  is green): the label hook's override folder (`helpers/test-stacks.ts` `LABELS_FOLDER`, now removed by the global
  teardown) and `stack-cleanup.e2e.test.ts`'s `strut-foreign-*` parent folder. `test-stacks.test.ts` uses `tempFolder`.
- Local gate after the merge (2026-12-28, Docker on): 48 files passed / 2 skipped, 876 tests passed / 9 skipped,
  coverage 94.57/88.7/95.4/95.34, build OK; no container, volume or image left by the run.

---

# fix/framework-058-codes-28: framework 0.5.8's connection codes (issue #28)

Stacked on `fix/setup-failures-25` (#25, PR #29): merge #29 first, then this branch's PR. Patch
changeset `.changeset/framework-058-codes.md` (no `changeset version`: the coordinator versions and
merges).

## Why
Framework 0.5.8 gives an unreachable database and a refused login their own codes
(`database_unreachable`, `database_login_failed`, exit 5) with `data.keys`, and
`database_permission_denied` gains `data.grants` / `data.grantsFor`. A refused login's message now
shows only the driver's code ("driver message not shown"), so reading the driver's words alone
misses PostgreSQL 28000 and MySQL/MariaDB 1698.

## Done
- `command-failure.ts`: `database_unreachable` → unreachable, `database_login_failed` → login
  refused, read by code first (a Map, so no prototype keys); 0.5.8's human output counts by the
  catalog's message shapes only with a hint; `keys` from `data.keys` (envelope only).
- `own-server-check.ts`: `connectionProblem` reads the two codes first; `FrameworkDenial.grantsFor`
  (only when the shown statements are the framework's own `data.grants`).
- `database-rights.ts`: the GRANT intro says "for the app's own login (DB_USERNAME)" or "for the
  migrations' login (DB_MIGRATION_USERNAME)".
- `migrate.ts` / `database.ts`: the framework's keys and fix (without its "then run the command
  again"; setup says how to go on).
- Fixtures, all CAPTURED (`test/fixtures/framework-058-output.ts`):
  - 2026-12-23, no server needed: unreachable on MySQL, MariaDB, PostgreSQL, an unopenable SQLite
    file, an unresolvable host;
  - 2026-12-27, throw-away mysql:8.4 (8.4.13), mariadb:11.4 (11.4.14), postgres:18-alpine (18.7),
    removed afterwards, app generated by this installer with framework 0.5.8 + auth 0.5.6 from npm:
    PostgreSQL 28P01 and 28000 (a `reject` line in pg_hba.conf), MySQL 1045 and 1044 (grants for
    the app's login), MariaDB 1698 (root limited to the socket), PostgreSQL schema CREATE (grants
    for the migrations' login). These replace the fixtures DERIVED from the framework source on
    2026-12-23; they matched except MariaDB 1698, printed as
    `ER_ACCESS_DENIED_NO_PASSWORD_ERROR (errno 1698)`. `framework-058-derived.ts` is deleted.
- Tests: `test/command-failure-058.test.ts`.

## Not done
- Raising `FRAMEWORK_RANGE` / `MINIMUM_VERSIONS` to 0.5.8 (touches the 0.5.5 acceptance pins and the
  env-key fixtures); the classifier reads 0.5.6 to 0.5.8 output either way.

## How to verify
`npm ci && npm run ci`. Just these: `npx vitest run test/command-failure*.test.ts`.

## Gate
See the PR and the last commit on this branch.
