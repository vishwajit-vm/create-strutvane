# fix/e2e-stack-cleanup: docker.e2e cleans up its Docker stacks when a run is stopped (issue #26)

Branch off `origin/main` 969dfbd (0.5.5). Test-only: nothing in `src/`, `skeleton/` or the
package's `files` changes, so no changeset.

## Why
An interrupted run that included `docker.e2e` (Ctrl+C, a killed process, a CI cancel) left its
`s13-<db>-*` Compose projects up. Each keeps a network; after a few, Docker had no address pools
left and every later Docker test on the computer failed, other projects' included (2026-12-20:
nine to ten stacks removed by hand before the 0.5.5 gate).

## Done
- `test/helpers/test-stacks.ts` (pure): the labels `strutvane.test=create-strutvane` (fixed),
  `strutvane.test-run=<run id>` and `strutvane.test-folder=<compose working folder>`; the compose
  label override; argument rewriting for `docker compose … -f …`; parsing `docker inspect`; the
  selection rules (`runResources`: test label AND this run; `isStale`/`staleResources`: test
  label AND folder gone AND older than 6 h; unreadable → kept); `staleRunFolders`.
- `test/helpers/compose-label-hook.ts`: a `--import` preload (through `NODE_OPTIONS`, only when
  `STRUT_TEST_RUN_ID` is set) that adds `-f <label override>` to every `docker compose … -f …` call
  of the installer and `strut.js`. Why not a fake docker: the installer only runs real
  executables without a shell, so a wrapper script cannot stand in on Windows.
- `test/helpers/test-stacks-docker.ts`: list labelled resources (re-checked on the inspected
  labels), `removeRun`, `sweepStale` (old run folders under `<tmp>/create-strutvane-e2e`, then
  stale labelled resources), `onInterrupt` (SIGINT/SIGTERM/SIGHUP/beforeExit/exit, re-raises the
  signal when nobody else listens), `labelHookEnv`, `runFolder`.
- `test/global-setup.ts` (vitest.config.ts `globalSetup`): run id → `provide`, sweep, and remove
  this run's resources + run folder at teardown or when the main process is stopped.
- `test/docker.e2e.test.ts`: project folders in the run folder, children labelled through the
  hook, the production image test labels `docker build`/`docker run`, cleanup in `afterAll` AND on
  signals/exit.
- Tests: `test/test-stacks.test.ts` (unit, no Docker, incl. properties "nothing without the test
  label is ever selected"); `test/stack-cleanup.e2e.test.ts` (Docker: an interrupted run's
  labelled stack is removed by the next sweep with its network and volume; a fresh labelled stack
  and an unlabelled stack whose folder is gone are kept).

## Limits
- A run killed outright (no handler runs anywhere) is cleaned by a later run's setup only after
  6 hours (its run folder then goes first, then its stacks).
- `own-server.e2e` (`s13own-*` containers) is not labelled; it was out of scope.
- Stacks made before this change carry no label and are never touched by the sweep.

## How to verify
`npm ci && npm run ci` (Docker running → docker.e2e, own-server.e2e and stack-cleanup.e2e run for
real). Afterwards `docker ps -a --filter label=strutvane.test=create-strutvane` is empty.
`npx vitest run test/test-stacks.test.ts` for the rules alone.

## Gate
2026-12-20, Windows, once through the slot runner (agent-reported), on 3b17630: `npm ci` exit 0,
`npm run ci` exit 0.
- 43 files passed, 2 skipped (the opt-in auth-features.e2e and framework-integration, as before).
- 820 tests passed, 9 skipped (one more than on main: stack-cleanup.e2e's "Docker absent" case).
- Coverage 94.53 / 88.53 / 95.37 / 95.28; build OK; 665 s with Docker up, so the Docker suites ran
  for real (inferred from the skip count and duration).
- `stack-cleanup.e2e.test.ts` alone: 1 passed (Docker), 25.8 s.
- Label proof for the installer's own stack: `npx vitest run test/docker.e2e.test.ts -t SQLite`
  (slot runner, 1 passed in 115.6 s) while a watcher listed labelled resources: the installer's
  `…-app-1`, `…-mailpit-1` and `…_default` network carried `strutvane.test-run=<run>` and
  `strutvane.test-folder=<project>\docker`, and all were gone afterwards.
- Afterwards: no container, network, volume or image with `strutvane.test=create-strutvane`
  left, and `<tmp>/create-strutvane-e2e` empty. The thirteen `s13-*` containers still on this
  computer are 6 to 13 days old and unlabelled (earlier runs, not this branch's), so they were
  left alone.
