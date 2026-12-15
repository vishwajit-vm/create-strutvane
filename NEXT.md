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
