# fix/catalogue-released-addons: offer the add-ons now on npm (2026-12-29)

Branch off `origin/main` 9d94b4f. Agent for the account A coordinator; PR open, not merged (the
coordinator merges and versions: `RELEASE_ENABLED=true`).

## Done
- `src/data/catalogue.json` copied from the hub catalogue tool (hub PR on branch
  `catalogue/1229-released-addons`, stacked on hub#59), Biome-formatted; never hand-edited. Live npm
  data of 2026-12-29: 15 add-ons released (0.1.0 each; ranges in the PR body), newer releases of the
  rest. 26 add-ons offered without `--preview-catalogue`; placeholder-only names stay unpublished.
- `version.ts`: framework `^0.5.8` (npm latest; pdf and mail-templates declare `^0.5.8`, so with the
  old `FRAMEWORK_VERSION` 0.5.7 they stayed hidden), auth `^0.5.7`, ui `^0.5.2` (the snapshot lists
  them, and `install-versions.test.ts` keeps floors at or above the snapshot); new `DESIGN_RANGE`
  `^0.5.0` for crisp/vivid (ui moved alone).
- Questions now visible: AI assistants (default on → `@strutvane/agent-tools`, which appends its
  marked block to the installer's AGENTS.md), activity history (default on with teams →
  `@strutvane/activity-log`), API access "OAuth 2.1 server" (`@strutvane/oauth-server`). Their
  installers take no flags (`node strut add <pkg> --yes`); none of the 15 blocks declares questions.
- Tests: catalogue offer list, placeholder names stay unpublished, `npm-released.ts` pin,
  availability (visible questions, recommended count 7, `--api oauth` accepted, defaults), version
  floors; end-to-end runs on the stand-ins pass `--no-agents` (no agent-tools stand-in).
- README (versions, add-on table with npm links), CLAUDE.md, changeset (patch).

## Overlaps (for the coordinator)
- #34 (auth kits) sets the same `AUTH_RANGE`/`MINIMUM_VERSIONS` auth values (0.5.7): trivial conflict.
- #33 (Strata default) rewrites the design rows of `CORE_RANGES`/`MINIMUM_VERSIONS` with
  `forEachDesign(UI_RANGE)`: after this PR it must use `DESIGN_RANGE` (ui is `^0.5.2`, designs
  `^0.5.0`). It also hand-adds a `strata` catalogue entry; the hub source should get it instead.
- media-library, notification-channels and oauth-server 0.1.0 publish `strutvane.installs` blocks
  that break the manifest rules (see the hub PR); listed from the hub source until they fix it.

## How to verify
```bash
npm ci
npm run ci        # 3x
```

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
