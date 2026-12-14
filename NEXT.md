# fix/0.5.2-stale-volumes: create-strutvane 0.5.2 (2026-12-14)

Branch off `origin/main` 52fe455 (0.5.1). Fixes the lead's Docker-mode run in a folder that had
held an earlier `my-app` (I-04, I-05, I-06). Changeset `stale-docker-data.md` (patch),
`changeset version` run (0.5.2), package-lock root version lines 3 and 9 bumped. PR to `main`,
not merged. Proof with real Docker: hub `packages/_work/_acceptance/ACCEPTANCE-2026-12-14-installer-052.md`.

## Done (tests in brackets)
- **I-04 leftover Docker data** (`src/steps/docker-leftovers.ts`): every NEW `.env` in Docker
  mode (create, fresh clone, restored `.env`) writes `.strutvane/local/docker-name-unclaimed`;
  the database step, after the Docker checks and before the first `up`, lists containers/volumes/
  networks under `COMPOSE_PROJECT_NAME` (label exact match + exact `<name>_<volume key>` names).
  Terminal: note with exactly what would be deleted, then remove (default) / rename / stop.
  `--yes`/CI: never deletes; next free `<name>-N` written to `.env` (`.env.example` keeps the
  plain name) + the `docker volume rm …` line. Marker removed once claimed, so own volumes never
  count later (`test/docker-leftovers.test.ts`).
- **I-04/I-06 minimum versions** (`src/steps/installed-versions.ts`, `MINIMUM_VERSIONS` in
  `src/version.ts`: framework 0.5.4, auth 0.5.2, ui/designs 0.5.0): after npm, the core train is
  probed (`node -e` in the app container, or node_modules on disk); older → `npm install
  <pkg>@^<min>` (rewrites package.json + lockfile), re-probe, else fail naming the volume/folder.
  Only registry ranges that admit the minimum are checked (file: copies and pins are left alone).
  (`test/install-versions.test.ts`)
- **I-05 re-verify done steps** (`Step.stillDone`, `runner.ts`): install (packages present and not
  stale) and migrate (`migrate:status --json` with an empty `ran` list → run again; unreadable
  status keeps the record) are checked on resumed runs once their needs are done.
- Found in the proof: Ready box claimed "the one you typed" after migrate re-ran with a one-time
  password → fixed in `main.ts` (+ STRUT_ADMIN_PASSWORD handed over when migrate was done).

## Not done / next
- Raise `MINIMUM_VERSIONS` with every installer release (comment in version.ts says so).
- The interactive clack prompt was not driven in a real terminal (scripted-prompter tests + a
  real-Docker run of the remove path only).
- No skeleton change needed: strut.js already reads `COMPOSE_PROJECT_NAME` from `.env`.

## How to verify
`npm ci && npm run ci`; then the proof steps in the acceptance file (pack, create twice, remove
the node_modules volume, `npm run setup`).
