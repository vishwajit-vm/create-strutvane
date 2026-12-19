# fix/multi-project-docker: create-strutvane 0.5.3 (2026-12-15)

Issue #20: several Strutvane projects on one computer in Docker mode. Branch off `origin/main`
3340c9c (0.5.2). PR to `main`, not merged. Proof with real Docker: hub
`packages/_work/_acceptance/ACCEPTANCE-2026-12-15-multi-project.md` (three projects, all passed).

## Done
- `names.ts` `folderCode` / `uniqueComposeName`: a new `.env` gets `<folder>-<6 hex of the path>`;
  `.env.example` keeps the plain name; existing `.env` names are kept (`compose.ts`,
  `docker-leftovers.ts`, `installed-versions.ts` fall back to the unique name).
- `templates/compose.ts` `IMAGE_VOLUMES`: every image VOLUME has a named volume (checked against
  the real images on 2026-12-15: only mysql `/var/lib/mysql` and postgres `/var/lib/postgresql`
  declare one; redis 8-alpine, mailpit, meilisearch and node declare none).
- `finish.ts`: Docker mode + log viewer → `LOG_VIEWER_TOKEN` line; + inspector → gate line.
- Skeleton re-vendored from strutvane-skeleton `fix/multi-project-docker` 0e67797 (strut.js
  multi-project runtime + skeleton#16); the fake framework fixture gained `schemaMigrationStatus`,
  `freshMigrations`, `MigrationError`, `sql`, `grammar.dialect`, `run`.
- Tests: `test/multi-project.test.ts`; docker-leftovers, main-flow, strut-forwarding and
  docker.e2e follow the unique name (docker.e2e reads it from the app's `.env` for exec/cleanup).
- Changeset `several-projects-docker.md`, version 0.5.3.

## Review fixes (2026-12-15, session 3; the version stays 0.5.3, CHANGELOG text updated at the end)
- [x] 1: `newComposeName` = name + `randomBytes(3)` hex, written once into `.env`
  (`compose.ts` `composeName` writes one when `.env` has none; no path-derived name anywhere).
  Leftovers read each container's state and `working_dir` (JSON per field): running containers
  or containers made in another folder are another project's: only Rename (default) / Stop, and
  that folder is named; volumes only: "may belong to a project that was moved", Rename default,
  Remove offered; never `rm -f`. Test file pins the random code with `vi.mock`.
- [x] 5 (installer half): `COMPOSE_NAME_PATTERN` `^[a-z0-9][a-z0-9-]*$`; `composeProjectName`
  never yields `_` or a leading `-`; `claimComposeName` stops with a clear message on a bad name.
- [x] 7 (installer half): `sameFolder` realpath + case-insensitive on win32/darwin.
- [x] 8: `SESSION_COOKIE=<slug>_<code>_session` in `.env` (the same code as the Docker name;
  `.env.example` keeps `<slug>_session`); README paragraph on several projects and port moves;
  leftovers parse `docker ps` as JSON per field. (No XSRF cookie name setting exists in the
  skeleton, so nothing to change there.)
- [x] Re-vendored from skeleton `fix/multi-project-docker` 031e0577954cc0d18f0ac4ad1ca54fb34cef8c63;
  strut-forwarding fake prints JSON fields; CHANGELOG 0.5.3 text updated (no new version).
- [x] Gate at 05b4550 (slot runner): exit 0. 693 passed / 8 skipped (35 files, 2 skipped); coverage 93.88 / 87.42 / 94.93 / 94.76; build OK.
- [x] Real-Docker re-proof (hub `_work/_acc1215mp/proof2-4.log`, acceptance file section "Review fixes, second round"). findLeftovers read the real JSON listing: running, plus another folder.

## Second review (2026-12-15, session 4)
- [x] N1/N5 (installer half): `writeNameRecord` writes `.strutvane/local/docker-name.json`
  `{ name, folder: realpath, generated: true }` whenever the name is claimed (new .env, `-2`
  rename, removal); `hasOwnCode` (a shape test) removed.
- [x] N8: an invalid legacy name points at `node strut services:rename --yes`.
- [x] N7: sameFolder resolves each side on its own; exact when both are real paths.
- [x] Re-vendored from skeleton 675f42c8bc8df2e4aa684bebcbe6bc2706e77574; the forwarding test
  writes the record and expects `down` without -v.
- [x] Gate (head 3c6cb9c, slot runner): `npm ci` + `npm run ci` exit 0: 695 passed / 8 skipped, coverage 93.99 / 87.58 / 94.93 / 94.84. PR body updated.

## Third review (2026-12-19, session 5; skeleton strut.js only)
- [x] Re-vendored from skeleton `fix/multi-project-docker` d6ea900ced58389b9562e3b9f27d87f6c45857ab
  (324e40a): M1 the recorded folder judged like a container folder (unknown refused until
  `--adopt-moved`, adoption writes generated: false), L1 a record from another system or in git
  is refused as machine-local (`git rm --cached`), L2 a record without an absolute folder counts as
  missing, L3 a fresh `.env` lock moved aside is put back, never deleted. `cmp` of
  `skeleton/template/strut.js` and the skeleton's `template/strut.js`: identical. No installer
  source or test change was needed. CHANGELOG 0.5.3 line extended (the version stays 0.5.3).
- [x] Gate (head 324e40a, slot runner, once): `npm run ci` exit 0: 695 passed / 8 skipped
  (35 files, 2 skipped), coverage 93.99 / 87.58 / 94.93 / 94.84, build OK. PR body updated.

## Next
- After the skeleton PR merges: re-vendor from skeleton `main` (`npm run vendor:skeleton -- --ref
  <main sha>`), gate again.

## How to verify
`npm ci && npm run ci`; the proof steps in the acceptance file (pack, create three projects, dev,
second dev, held ports, services:destroy).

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
