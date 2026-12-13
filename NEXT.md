# feat/core-0.5: create-strutvane on the 0.5 core train → 0.5.0 (2026-12-13)

Branch off `origin/main` ba99186 (0.4.1). Changeset `core-train-0-5.md` (minor), `changeset
version` run (0.5.0), `package-lock.json` root version lines 3 and 9 bumped. PR to `main`, not
merged.

- **Ranges:** `src/version.ts` `FRAMEWORK_RANGE` / `AUTH_RANGE` `^0.5.0`, `FRAMEWORK_VERSION`
  `0.5.0` (framework, auth, ui, both designs 0.5.0 on npm, checked 2026-12-13);
  `test/generated-files.test.ts` expects `^0.5.0`.
- **Skeleton re-vendored** from strutvane-skeleton `feat/core-0.5` c48511e (skeleton#14, not merged
  yet): `npm run vendor:skeleton -- --repo <skeleton clone> --ref <full sha>` (a short sha fails
  `test/vendored-skeleton.test.ts`, which wants a full commit or a tag). **If skeleton#14 merges
  with a different head, re-vendor from skeleton `main` before merging this.**
- **Catalogue snapshot rebuilt** (`src/data/catalogue.json`, then `biome format`) with the hub
  catalogue tool from hub branch `feat/catalogue` d15a218 (still unmerged), in a scratch copy, from
  live npm data of 2026-12-13. Changes needed in the hub (made in the scratch copy only):
  1. `source.json` `framework.lines` add `"0.4"`, `"0.5"`;
  2. `framework`, `auth`, `ui`, `crisp`, `vivid`, `create-strutvane` and `strutvane` (npx 0.2.0 is
     now a full release): status `released`, `since` `"0.4"`, framework `^0.5`;
  3. `health`, `redis`, `social-login` (`^0.3 || ^0.4 || ^0.5`), `charts`, `import-export`,
     `log-viewer`, `search` (`^0.4 || ^0.5`) and `dashboards` (`^0.5`): status `released`, no
     `phase`;
  4. tool: `src/manifest/schema.ts` `installsSchema` accepts `providers` (module names of the
     package itself; health, inspector, observability and queue-dashboard publish it);
  5. **inspector 0.2.0, observability 0.1.2 and queue-dashboard 0.1.0 fail the manifest rules**
     (description over 60 characters; inspector's `INSPECTOR_ENABLED` env description over 120)
     so the build refuses them. They were built as unpublished (their versions removed from a
     copy of the npm snapshot, source status `in-development`), so they are not offered until a
     release fixes the manifest (or the hub raises the limits; the installer's own limit is 60
     too, `src/catalogue.ts` `MAX_DESCRIPTION`).
  Result: 49 entries, 15 published; offered for 0.5: charts, dashboards, health, import-export,
  log-viewer, redis, search, social-login (`test/catalogue.test.ts`). `catalogue.ts check` also
  reports older ecosystem problems (catalogue fields without `manifestVersion` in design-crisp,
  log-viewer, search, social-login; `strutvane.name` in log-viewer/search/social-login); not
  build errors, not fixed here.
- **`DEFAULTS.features` is now `[]`** (was `['log-viewer']`, from RFC-0004). With log-viewer 0.1.0
  offered, every new app would have got it (and its peers hono, express, react) by default; the
  0.4 installer added nothing. The lead decides whether to pre-select it again. Tests:
  `registry`, `questions` (review shows `none`), `availability` (G-10), `options-and-flags`.
- **`install:<name>`:** framework 0.5 has it for an installed package that declares an installer;
  `test/fixtures/framework-commands.ts` `PACKAGE_INSTALL_COMMANDS` (`install:*` and the published
  add-ons with an installer), used by `test/printed-commands.test.ts`. `make:controller` added
  (0.5.1 `help --json` in the skeleton's integration app).
- **README:** 0.5 banner (no `-next`), npm badge, catalogue paragraph (2026-12-13 list),
  `node strut add` / `install:<name>`, v1 migration rows without the old tag/package manager names.
- **Verify:** `npm ci`, then `npm run ci` 3× with `STRUT_FRAMEWORK_TARBALL` /
  `STRUT_AUTH_TARBALL` = `npm pack` of the PUBLISHED framework 0.5.0 / auth 0.5.0 (so
  `test/auth-features.e2e.test.ts` runs on the real packages); Docker e2e runs when Docker works
  (own, uniquely named projects).

# STOP 2026-12-07 ~20:20 IST (weekly usage cap) — WIP, gate NOT finished
- H-07 wording (issue #13, test/admin-password-wording.test.ts), catalogue rebuild (issue #14, src/catalogue.ts, src/data/catalogue.json, test fixture), skeleton re-vendored at e2bd0ce (skeleton#11), changeset installer-0-4-1.md. Gate run 1 was in progress (_test-logs/inst-041-gate1.log). Next: review, gate 3x, PR with Closes #13 / #14.

# NEXT.md: create-strutvane `fix/0.4.1-installer` → 0.4.1 (2026-12-07)

From the 0.4 acceptance run (hub `packages/_work/_acceptance/ACCEPTANCE-2026-12-06-0.4.md`).
Branch off `main` c6f4816 (the released 0.4.0). One commit per fix; patch changeset
`installer-0-4-1.md`. `changeset version` NOT run.

- **H-07 (#13), wording.** The behaviour stays (it is the secure one): a generated admin password
  is printed once, at the end, only in an interactive run (`interactive` = TTY and not `--yes` and
  not CI). With `--yes`, in CI or without a terminal it is never printed, because that output
  usually lands in a kept log. Fixed text: `--help` "generate (shown once, interactive runs only;
  never printed with --yes or in CI)", the question "Generate one and show it once at the end",
  the README step 6, and the Ready box: `readyLines(..., withheld)` says "not printed (runs with
  --yes, in CI or without a terminal never print it). Set one with: node strut auth:user:password
  <email>" when a password was made but withheld (the neutral "not shown here" stays for an admin
  that already existed). Tests: `test/admin-password-wording.test.ts` (help, question, Ready box
  three ways, README), `main-flow`, `recovery-and-resume`, `printed-commands` scans the new line.
- **Empty catalogue (#14).** Why: `src/data/catalogue.json` was still the hub's spike 21 seed
  (2026-11-16): every entry `published: false`, framework lines 0.2/0.3/1.0 only. Not the
  installer's filter. Framework 0.4.0 has NO `build-catalogue` command (checked in the published
  tarball); the builder is the hub's catalogue tool, which lives only on the unmerged hub branch
  `feat/catalogue` (d15a218, `catalogue/`). Its `source.json` is stale too: run unchanged against
  live npm it refuses to build (9 problems). Rebuilt with that tool from a scratch copy, live npm
  data of 2026-12-07, and these source/tool changes (to be made in the hub, NOT made there):
  1. `framework.lines` add `"0.4"`;
  2. `framework`, `auth`, `ui`, `crisp`, `vivid`, `create-strutvane` status `released` (since
     `0.4`, framework `^0.4`); `strutvane` (npx) stays `in-development` (npm has only pre-releases);
  3. `health`, `redis` and `social-login` status `released` (drop `phase`), framework
     `^0.3 || ^0.4`;
  4. tool: `src/manifest/schema.ts` `installsSchema` must accept `providers` (string array):
     `@strutvane/health` 0.2.0 publishes `strutvane.installs.providers`, which framework 0.4's
     `node strut add` uses; the tool rejects it as an unknown field.
  Result: 49 entries, 9 published; offered add-ons (published `latest` accepts 0.4, checked with
  `npm view`): `@strutvane/health` 0.2.0 (compat/peer `^0.3.0 || ^0.4.0`, manifestVersion 1),
  `@strutvane/redis` 0.2.0 (compat/peer `^0.3.0 || ^0.4.0`, released 2026-12-07, so the snapshot
  was rebuilt) and `@strutvane/social-login` 0.3.0 (compat/peer `^0.3.0 || ^0.4.0`). Not offered:
  every other add-on (only `0.0.0-reserved.0` placeholders). So the social login question, the
  cache store question (Redis) and question 22 are asked again; monitoring stays hidden
  (observability unpublished). Tests: the engine tests (follow-ups, preview, refusals) now mock
  the bundled snapshot with the seed kept as `test/fixtures/catalogue-preview.json`
  (`catalogue`, `registry`, `questions`, `generated-files`); new shipped-snapshot tests in
  `test/catalogue.test.ts`; `availability.test.ts` updated to the real state.
- **Skeleton re-vendored** from strutvane-skeleton `main` e2bd0ce (skeleton#10 merged, refs
  strutvane-skeleton#11): comments say `node strut add <name>`. `SKELETON_GAPS` in
  `test/printed-commands.test.ts` is now empty (all three `install:*` gaps gone).
- **Follow-ups (not done here):**
  - the hub: merge `feat/catalogue` with the four changes above, then copy its built
    `catalogue.json` here for every release that moves the framework line;
  - DONE 2026-12-08 (review): the Ready box prints `Finish: node strut add <package>` per picked
    add-on (`addOnLines` in `src/finish.ts`, `test/ready-addons.test.ts`). Whether setup should run
    it itself is still open;
  - social-login is offered twice (the social question and question 22's identity group).

# feat/framework-0.4: create-strutvane on the 0.4 core train (2026-12-06)

- **2026-12-06 later:** skeleton re-vendored from merged skeleton main 562a253 (core train `^0.4.0` in `skeleton/`). The catalogue rebuild stays a follow-up: the bundled snapshot already offered no add-on under 0.3 (G-10), so 0.4 changes nothing there.

- `src/version.ts`: `FRAMEWORK_RANGE` and `AUTH_RANGE` `^0.4.0`, `FRAMEWORK_VERSION` `0.4.0`, docs
  comments say why (RFC-0009 allow-list; the 0.4 CLI refuses add-ons whose compat doesn't accept
  0.4). `test/generated-files.test.ts` expects `^0.4.0`. Changeset `framework-0-4.md` (minor).
- **Not done here (on purpose): re-vendoring the skeleton.** It needs skeleton
  `feat/framework-0.4` merged first; then `npm run vendor:skeleton` in a follow-up. The installer
  overrides the vendored skeleton's core-train ranges with `FRAMEWORK_RANGE`/`AUTH_RANGE`, so
  generated apps get `^0.4.0` already.
- `src/data/catalogue.json` (generated by `strutvane build-catalogue`) not touched: its
  `frameworkLines` stop at 0.3 and every published add-on entry still declares `^0.2`/`^0.3`, so
  under 0.4.0 no catalogue add-on is offered until the catalogue is rebuilt with 0.4 releases.
- Gate: local, `STRUTVANE_TEST_DOCKER=off`, with `STRUT_FRAMEWORK_TARBALL` (framework 0.4.0 `npm
  pack`, main 44a8ed5 content e9129fa) and `STRUT_AUTH_TARBALL` (auth `feat/framework-0.4` pack),
  so `test/auth-features.e2e.test.ts` ran on the real 0.4 packages.
- Merge order: framework 0.4.0 live → ui → designs → auth → skeleton → installer re-vendor.

# NEXT.md: create-strutvane `fix/0.3.x-acceptance` → 0.3.1 (2026-12-06)

From the 0.3 acceptance run (hub `packages/_work/_acceptance/ACCEPTANCE-2026-12-05-0.3.md`).

- **G-10:** the `--features` help default is computed from what the bundled catalogue really
  installs (`[none]` today), not `DEFAULTS.features` (`[log-viewer]`, dropped quietly because
  log-viewer is not published for this framework). Test: `test/availability.test.ts`.
- **G-07:** `CACHE_STORE` / `QUEUE_CONNECTION` follow the recorded cache answer (`database` →
  both `database`; `redis` → `file` until @strutvane/redis switches it, queue `database`). The
  migrate step runs `node strut cache:table` / `queue:table` after `auth:migration`, skipping a
  command whose migration already exists (the framework refuses a second copy). Stand-in
  framework: both commands plus the database API `tests/support/test-database.ts` uses. Tests:
  `test/migrate-tables.test.ts`, `test/skeleton-render.test.ts` (7), call sequences, e2e.
  The generated table migrations fail `npm run typecheck` until the framework fixes G-06
  (`ColumnBuilder` has no `primary()`); they run fine. Release after the framework fix.
- **#142:** `config/auth.ts` (`configAuth`) writes `passwords: { rejectCommon: true }`.
- **Last commit: skeleton re-vendored** from strutvane-skeleton `fix/0.3.x-acceptance` (PR #8,
  f7c1428). After that PR merges, re-run `npm run vendor:skeleton -- --ref <main commit>` so
  `vendor.json` pins a commit on the skeleton's `main`.

# NEXT.md: create-strutvane `fix/vapt-config-auth` → 0.3.0 (2026-12-05)

On top of `fix/api-prefix-laravel` (PR #7, included).

- **Version 0.3.0**: changesets left pre mode (decision #137, plain 0.x). `FRAMEWORK_RANGE` and
  `AUTH_RANGE` `^0.3.0`, `FRAMEWORK_VERSION` `0.3.0` (`src/version.ts`); the designs follow the
  core-train range. **Do not release before auth, ui, design-crisp and design-vivid 0.3.0 are on
  npm** (the designs' published peer excludes ui 0.3).
- **Vendored from the MERGED skeleton `main` commit `efc35f3b6de779ade684596b3feb8647dbcb0660`**
  (2026-12-05; skeleton PRs #6 and #7 merged). It replaced the branch commit `d789eef` used for
  local testing; the two commits have identical trees, so only `skeleton/vendor.json`'s `ref` and
  `commit` changed. Checked: all 68 vendored files match skeleton `main`'s blobs (vendor.json and
  the bytes on disk). The skeleton registers every config file in `config/index.ts`, binds auth mail and marks
  `users` global.
- Stand-ins (`test/fixtures/packages`): a container (`singleton`/`has`/`make`),
  `MailManagerToken`, `@strutvane/framework/core` `LoggerToken`, auth's `AuthMailerToken`.
- `test/fixtures/framework-commands.ts`: the 21 commands framework 0.3.0 adds (cache, mail,
  notifications, queue, schedule), from `node strut help --json` on the published 0.3.0.
- `test/skeleton-render.test.ts` bug 2: every config file is loaded by `config/index.ts`
  (defineConfig file, or plain data wrapped there), and `auth`/`tenancy`/`ui` are listed whenever
  their file exists (fails on the old vendored skeleton).
- **New opt-in `test/auth-features.e2e.test.ts`** on the REAL framework and auth: the installer
  creates an API app with sign-in on the stand-ins, then the real packages replace them as tarball
  installs (`.strutvane/local/real/`) and `node strut setup` re-runs the installer's migrate step.
  Signed out, the two-factor and verification routes refuse (401/403, the session guard answers
  403), a made-up auth route is 404 (the control), and an unconfirmed account gets 403
  `email_not_verified`. Why not real packages through `STRUT_LOCAL_PACKAGES`: those are `file:`
  folder links, and the framework refuses to load commands from a package outside node_modules
  ("Unknown command auth:migration"). Runs with `STRUT_AUTH_TARBALL` (+ optional
  `STRUT_FRAMEWORK_TARBALL`) or `STRUT_E2E_REGISTRY=1` (once auth 0.3.0 is published).
  2026-12-05, auth 0.3.0 tarball from `fix/vapt-config-auth` + published framework 0.3.0:
  **3 passed** (176 s).
- Gate 2026-12-05 (Windows, Node 24): `npm ci`, then `npm run ci` 3×: **583 passed, 7 skipped**
  each run (the opt-in real-package e2e skips without its variables); coverage 93.73 / 86.76 /
  95.38 / 94.48; build OK.
- Gate after the re-vendor from skeleton `main` (2026-12-05, Windows, Node 24.21, npm 11.19,
  shared machine): `npm ci`, then `npm run ci` 4 times: runs 1, 2 and 4 **583 passed, 7 skipped**
  (coverage 93.73/86.76/95.38/94.48, 93.69/86.76/95.38/94.48, 93.66/86.67/95.38/94.48; build OK).
  Run 3: 582 passed, 1 failed, `docker.e2e` MySQL: the db container missed compose's health
  deadline ("dependency db failed to start", 9 other containers were running on the machine), so a
  load timeout. That file re-run alone: 4 passed, 1 skipped.
- Real-package e2e after the re-vendor (2026-12-05): `test/auth-features.e2e.test.ts` with
  `STRUT_AUTH_TARBALL` = auth 0.3.0 packed from auth `main` 346b1d2 (PR #13 merged; `git archive`
  → `npm ci` → `tsdown` → `npm pack`) and framework 0.3.0 from npm: **3 passed** (64 s). Not run:
  anything needing ui or the designs at 0.3.0 (not published yet; this test does not use them).
- Left: release only after auth, ui and both designs 0.3.0 are on npm (on 2026-12-05 npm has
  framework 0.3.0, auth 0.2.0-next.5, ui 0.2.0-next.3, designs 0.2.0-next.1). Then run
  `STRUT_E2E_REGISTRY=1 npx vitest run test/auth-features.e2e.test.ts` against the registry.

# NEXT.md: create-strutvane `fix/api-prefix-laravel`: the API under `/api`, like Laravel (2026-12-02)

Decision of the lead (2026-12-02): generated apps serve their API under `/api`, exactly like
Laravel (tracking issue vishwajit-vm/strutvane-skeleton#5). It replaces the `/api/v1` of
2026-11-30 (section below).

- **Re-vendored for LOCAL TESTING ONLY** from the skeleton BRANCH commit `bfeede6`
  (`fix/api-prefix-laravel`, skeleton PR #6, not merged). **Before this PR merges, re-vendor from
  the MERGED skeleton `main` commit:** `npm run vendor:skeleton -- --ref <main commit>`, then
  re-run the gate; `skeleton/vendor.json` must name a commit on skeleton `main`.
- `config/api.ts` (`src/templates/app-files.ts`): `prefix: '/api'` (read from the skeleton), the
  public route `/api/health`, and **`version: ''`**: the prefix is the whole base. Why: published
  `@strutvane/auth` 0.2.0-next.3..next.5 appends `v1` when `config/api.ts` names no version, so
  without it sign-in would be at `/api/v1/auth` while the UI calls `/api/auth`. With it, every
  auth from next.3 answers at `/api/auth`, so this installer does not wait for the auth fix
  (auth PR #12). `AUTH_RANGE` is unchanged (`^0.2.0-next.5`).
- `AGENTS.md` / README / CLAUDE.md say `/api`; `src/skeleton/app.ts` and `src/version.ts` docs
  updated; the auth stand-in comment says `/api/auth`.
- Tests: `generated-files` "one prefix, /api like Laravel": `apiPrefix: '/api'`,
  `"prefix": "/api"`, `"version": ""`, `/api/health`, AGENTS.md, and NO generated file names
  `/api/v1` (four answer sets). `e2e`: `/api/health` answers, `/api/v1/health` is 404.
- Changeset `api-prefix-laravel.md` (patch; pre mode untouched).
- Gate `npm ci` + `npm run ci` (2026-12-02, machine under load from a framework gate): run 1 had
  one real failure (vendor.json pinned to a SHORT sha; re-vendored with the full sha). Run 2:
  582 passed, 4 skipped, 1 failed: `docker.e2e` MySQL, `npm install` inside took 7m17s (file-lock
  retry) and the CLI was killed (code -1): a load timeout. That file was re-run on its own:
  4 passed, 1 skipped (green).

# NEXT.md: create-strutvane `fix/printed-commands` → version 0.2.0-next.6 (2026-12-01)

> **DO NOT RELEASE this installer before `@strutvane/auth` 0.2.0-next.5 is on npm.**
> `AUTH_RANGE` is now `^0.2.0-next.5` (the first auth with `node strut auth:user:password`, auth
> branch `feat/user-password-command`). On 2026-12-01 npm has auth up to 0.2.0-next.4, so every
> app this version creates would stop at the install step ("a package version this app needs is
> not published yet") until auth next.5 is published. Check with `npm view @strutvane/auth versions`.

Found by the 2026-12-01 demo run of `npm create strutvane@latest demo-app -- --db sqlite
--no-docker --yes` (create-strutvane 0.2.0-next.5; log `../_test-logs/demo-create-1201.log`).

## Done
- **`@next` → `@latest` in every printed command.** `releaseTag()` (`next` for a pre-release) is
  replaced by `DIST_TAG = 'latest'` in `src/version.ts` (decision #131: every pre-1.0 release goes
  to `latest`; npm's stale `next` tags were removed 2026-12-01; `npm view create-strutvane
  dist-tags` = `latest`, `reserved`). Call sites: `src/args.ts` (help usage, 3 lines),
  `src/finish.ts` (the "same project without questions" command), `src/main.ts` (missing-name
  message), `src/swallowed-flags.ts` (2 lines). README and CLAUDE.md updated.
- **`node strut user:password` → `node strut auth:user:password <email>`**: `src/finish.ts`
  (Ready box), `src/main.ts` (no-terminal warning), `src/templates/project.ts` (generated README:
  also says it prompts without echo or reads `--password-env`, never a flag). `AUTH_RANGE`
  `^0.2.0-next.5`; the stand-in auth's version follows.
- **Other commands that never existed, removed** (they were allow-listed in the test):
  `node strut token:create` (`src/finish.ts`, README in `src/templates/project.ts`,
  `config/api.ts` in `src/templates/app-files.ts`: now "no command creates one yet") and
  `node strut install:teams` (`config/tenancy.ts` comment in `src/templates/app-files.ts`: now says
  what turning teams on takes). Source comments naming `install:redis` / `install:files` /
  `install:<name>` now say `node strut add <name>` (the framework's real command).
- **The test gap, closed for the whole class** (`test/printed-commands.test.ts`):
  - why `user:password` passed: it (with `token:create`, `install:teams`) was in a
    `NOT_PROVIDED_YET` allow-list since 2026-11-27, so the known gap stayed green and shipped. The
    list is gone; the installer's own text has no exceptions.
  - the scan only read `src/` literals: now it also renders 8 answer sets (each sign-in mode,
    teams, Docker MySQL/PostgreSQL, API stack, deploy recipes, dev container, typed password) and
    scans every generated file (comments included) plus the printed "Ready" box, the
    unfinished-setup message and the repeat command.
  - a command built at runtime (`node strut ${x}`, `'node strut ' + x`, `['strut.js', ...args]`
    outside the `runStrut` forwarder, `runStrut(ctx, list)` with no literal list) was skipped
    silently: it now fails. `npx strutvane <cmd>` is scanned too.
  - a self-test runs the scanner on `test/fixtures/printed-commands-sample.txt` (one case per
    failure class), and reverting `src/finish.ts` to the old text fails 6 tests (checked by hand).
  - tags: every `strutvane@…` / `create-strutvane@…` / `@strutvane/x@…` in `src/` literals must be a
    tag in `test/fixtures/npm-dist-tags.ts` (`latest`) or `${DIST_TAG}`; the help for
    `0.2.0-next.6` and `1.0.0`, the swallowed-flags message, the Ready output and every generated
    file are checked at runtime (strut.js's exact `create-strutvane@${version}` pin is allowed).
  - fixtures: `FRAMEWORK_COMMANDS` re-checked against the PUBLISHED framework 0.2.0-next.4 (exact
    match); `AUTH_COMMANDS` = published auth 0.2.0-next.4 (`install:auth` added) +
    `auth:user:password` (comment cites `feat/user-password-command`).
  - skeleton text: `SKELETON_GAPS` pins, per file, the three commands the vendored skeleton
    itself writes (`config/cache.ts` `install:redis`, `config/filesystems.ts` `install:files`,
    `bootstrap/providers.ts` `install:<name>`); accepted only in that file and only while the
    vendored file has it; shrink-only.
- Changeset `printed-commands.md` (patch) → `npx changeset version` → **0.2.0-next.6**.

## For other repos (found here, not fixed here)
- **framework 0.2.0-next.4:** `node strut add <package>` (and anything else using `channelSpec`)
  installs `@strutvane/<name>@next` when the framework is a pre-release (`releaseChannel()`), so
  since the `next` tags were removed `node strut add redis` fails the same way.
- **skeleton:** `config/cache.ts` (`node strut install:redis`), `config/filesystems.ts`
  (`node strut install:files`), `bootstrap/providers.ts` (`node strut install:<name>`): no such
  commands; the framework's is `node strut add <name>`. Re-vendor after the fix and delete the
  `SKELETON_GAPS` entries.
- **framework/auth:** `config/api.ts` `requireToken` (written for no-sign-in apps) is read by no
  package (grep of framework and auth 0.2.0-next.4 dist), so "every request needs an API token"
  in a no-sign-in app is not enforced by anything yet, and no command creates a token.

## Results
*(agent-reported; coordinator re-run pending)* `npm ci` + `npm run ci` 3x in a row, logs
`../_test-logs/installer-1201b-gate-{1,2,3}.log`. Every run: lint (the 1 old warning,
`env-and-templates.test.ts:43`), typecheck, **583 passed, 4 skipped** (28 files + 1 skipped),
build OK. Docker was up; the Docker e2e and own-server e2e ran (the 4 skips are the "no Docker"
variant, the framework tarball test, a non-Windows test and the skeleton-clone check).

| Run | Coverage (stmts / branches / funcs / lines) | Time |
|---|---|---|
| 1 | 93.69 / 86.71 / 95.38 / 94.48 | 299 s |
| 2 | 93.69 / 86.67 / 95.38 / 94.48 | 316 s |
| 3 | 93.73 / 86.76 / 95.38 / 94.48 | 493 s |

Earlier series `installer-1201-gate-{1,2,3}`: runs 1 and 2 green (583 passed, 976 s / 1,243 s
under load from other jobs); run 3 was killed when the Claude app restarted (vitest workers exited
with 0xC0000142, own-server e2e containers left running). That was the environment, not the
code: its three `s13own-*-j38-g4bi` containers were removed and the full series re-run above.

## Release order
1. `@strutvane/auth` 0.2.0-next.5 (branch `feat/user-password-command`) on npm, with
   `node strut auth:user:password`.
2. Only then this installer, 0.2.0-next.6. Before merging, re-check the auth command list in
   `test/fixtures/framework-commands.ts` against the published auth tarball.

## How to verify
```bash
npm ci
npm run ci                                   # 3x
npx vitest run test/printed-commands.test.ts  # the whole-class check
npm view @strutvane/auth versions            # must list 0.2.0-next.5 before releasing
```

---

# NEXT.md: create-strutvane `release/0.2.0-next.3` → version 0.2.0-next.5: skeleton ad1fe26 + `/api/v1` (2026-11-30)

## Done
- **Skeleton pin moved** from ea31741 (18 Nov) to strutvane-skeleton `main`
  **ad1fe2618fa0e972cbc0add75800c82d6062fcc8** (the integrated v2 template), pinned to the full sha
  (`node scripts/vendor-skeleton.ts --repo ../../skeleton --ref <full sha>`; the pin test refuses a
  short ref). It brings the role maps with scopes, every framework env key, the re-runnable
  sample-user seeder, the auth provider in `bootstrap/providers.ts`, `/api/v1`, `.gitattributes`,
  `storage/app/private`, and the `.npmrc` that exempts `strutvane`/`create-strutvane` from
  `min-release-age` plus `prefer-online=true` (`test/env-and-templates.test.ts` checks those lines).
- **API prefix `/api/v1`** (decision for now: follow the skeleton). The installer no longer has
  its own prefix: `skeletonApiPrefix()` (`src/skeleton/app.ts`) reads the `apiPrefix` of the
  rendered skeleton's `bootstrap/app.ts` `withRouting(...)` (comments ignored). If none is named,
  it uses the framework's default `/api`. It fails closed when there is no `bootstrap/app.ts`.
  What follows the prefix:
  - `config/api.ts`: `prefix`, the public route `<prefix>/health`, and the comment;
  - `AGENTS.md`: "served under /api/v1";
  - the README says `/api/v1`;
  - the e2e dev-server check asks for `/api/v1/health` and expects `/api/health` to be 404.

  **The lead may still choose `/api`:** that is one change in the skeleton (`apiPrefix` in
  `bootstrap/app.ts`, plus its comments, `VITE_API_URL`, `routes/api.ts` and the health test),
  then a re-vendor here. The installer code follows on its own. Only the `/api/v1` literals in
  `test/generated-files.test.ts` and `test/e2e.test.ts` need editing.
- **`AUTH_RANGE` raised to `^0.2.0-next.3`.** Checked in the published tarballs: 0.2.0-next.3 is
  the first auth that serves under `/api/v1/auth` (its `apiBase()`). 0.2.0-next.2 answers at
  `/api/auth`, so the UI (`VITE_API_URL` = `/api/v1`) would get 404s.
- **Test stand-ins** (`test/fixtures/packages`) now match the shapes the new skeleton uses. Their
  old shapes caused every e2e and Docker e2e failure (details below).
- **Changesets:** `skeleton-ad1fe26.md` and `api-v1-prefix.md`, plus the lead's
  `npm-latest-own-packages.md`, went into ONE `npx changeset version` → **0.2.0-next.5**. The
  earlier uncommitted next.5 bump was undone first, so all three land in one version. npm has
  only reserved, 0.0.0-stage and 0.1.0-next.0 of create-strutvane, so next.3, next.4 and next.5
  are all unpublished.
- **CLAUDE.md:** auth floor, the packages now on npm, stand-ins must follow the skeleton, the
  prefix rule.

## Cause and fix per failing test (the 13 failures in the first run after vendoring)
- **`vendored-skeleton`, "pinned to a full commit":** the ref was the short `ad1fe2618fa0`.
  Re-vendored with the full sha.
- **`generated-files`, "#33 /api, never /api/v1":** this was the old decision. The test is
  rewritten as "one prefix, /api/v1, in every file that names it", for four answer sets:
  - it checks bootstrap, `config/api.ts`, AGENTS.md, the health test and the UI default;
  - no `/api/...` without a version appears in app, routes, config, resources, tests,
    bootstrap, AGENTS or README.

  Three new `skeletonApiPrefix` tests cover quotes, the default with a comment present, and
  failing closed.
- **`e2e.test.ts` (7) and `docker.e2e.test.ts` (4):** the test-only stand-in framework and auth
  lacked what the new skeleton calls:
  - `User.query().where().exists()` in the re-runnable seeder. The error was "User.query is not a
    function": the seed failed and setup stopped at migrate. Git, resume, fresh clone, re-seed,
    production start and Docker then failed in turn.
  - `UserFactory.create({ email })` overrides.
  - `@strutvane/auth/provider`. The error was "./provider is not exported", which failed the
    generated app's own `npm test`.
  - `withRouting({ apiPrefix })`, and provider objects: the real auth provider is an object, not
    a class.

  Fixed in `test/fixtures/packages/strutvane-framework/{database,app}.js` and the new
  `strutvane-auth/provider.js`. No installer code and no security assertion changed for these.
  The installer itself was fine: a real install from npm worked before the stand-in fix (below).
- **`tests/feature/health.test.ts`:** NOT collected by the installer's Vitest, whose include is
  `test/**` and `src/**`. That failure was the generated app's own `npm test` output, printed
  inside the e2e assertion message. It had the same cause (`./provider` missing in the stand-in),
  so no include/exclude change was needed.
- **The auth 0.2.0-next.4 bug** (`auth:user:create` keeps accounts in memory) caused none of
  these. The installer never runs `auth:user:create`; the first admin comes from
  `createFirstAdmin()` in the seeder.

## Real install from npm (no stand-ins), 2026-11-30, this agent
Command: `node src/cli.ts realapp --db sqlite --no-docker --yes` in a scratch folder. Installed
from npm: framework 0.2.0-next.4, auth 0.2.0-next.3, ui 0.2.0-next.2, design-crisp 0.2.0-next.1.
- Exit 0; 4 migrations; the admin and 5 sample users are in SQLite.
- `npm test`: 4 passed.
- `node strut db:seed` again: "Admin exists (unchanged)", exit 0.
- After a fresh `migrate --seed` with a known one-time password, `node strut start`:
  - `POST /api/v1/auth/sign-in` returned **200** with a session cookie;
  - `/api/v1/health` returned `{"status":"ok"}`.

## Results (*agent-reported*; coordinator re-run pending)
- `npm ci` OK, then `npm run ci` 3× in a row (logs `../_test-logs/installer-1130c-gate-{1,2,3}.log`).
  Every run: lint (1 old warning, `env-and-templates.test.ts:43`), typecheck, **576 passed,
  4 skipped**, 28 files passed and 1 skipped, build OK.

  | Run | Coverage (stmts / branches / funcs / lines) | Time |
  |---|---|---|
  | 1 | 93.73 / 86.82 / 95.39 / 94.48 | 383 s |
  | 2 | 93.69 / 86.73 / 95.39 / 94.48 | 343 s |
  | 3 | 93.73 / 86.77 / 95.39 / 94.48 | 320 s |

  Docker was up and its containers reached the npm registry. The Docker e2e passed inside the
  gate, and on its own run before it (4 passed, 1 skipped: the "no Docker" variant).
- An earlier series (`installer-1130b-*`) went green, green, then red. Its run 3 took 5,820 s
  instead of about 350 s: the machine stalled or slept, a Vitest worker failed to start, and one
  seeder test timed out at 120 s. Keep-awake was requested and the whole series was re-run,
  giving the green 3× above.
- **Not mine, left alone:** containers `s13-sqlite-ofo-ebht-app-1` and `-mailpit-1` were already
  running (for hours) before these runs. They look like leftovers from an interrupted docker e2e
  run; whoever started that run should remove them.

## Skeleton changes to make (described, not done here)
- **`template/package.json`, `@strutvane/auth`:** `^0.2.0-next.2` → `^0.2.0-next.3`. The
  skeleton uses `/api/v1`, and auth next.2 serves `/api/auth`. Generated apps are already right,
  because the installer writes `AUTH_RANGE`.
- **The framework floor in `template/package.json` and `skeleton.json`:** `^0.2.0-next.0` names
  a version npm never had (published: next.1, next.2, next.4). Consider raising it to the oldest
  framework the template really boots on. It stays `^0.2.0-next.0` here because the installer's
  `FRAMEWORK_RANGE` is shared with ui and the designs, and design-crisp is still at next.1.

## Next
- Coordinator: re-run the gate 3× and review the commit; push, open a PR to `main` (PR-only),
  then release.
- If the lead picks `/api` instead: change the skeleton, re-vendor, update the two test literals.

## How to verify
```bash
npm ci
npm run ci
STRUT_SKELETON_REPO=../../skeleton npx vitest run test/vendored-skeleton.test.ts   # pin vs git
npx vitest run test/e2e.test.ts test/docker.e2e.test.ts                          # the second needs Docker
```

---

# NEXT.md: create-strutvane `release/0.2.0-next.3`: every `.env` key, decision #132 (2026-11-27, UNCOMMITTED on 1a790ae)

Framework side: `v2/env-connections` (worktree `strutvane-work/fw-env`, uncommitted), which adds
`DB_MIGRATION_URL/USERNAME/PASSWORD` (used by migrate/migrate:*/db:seed),
`DB_MIGRATION_REPLAY_TIMEOUT`, `DB_UNSAFE_NO_TLS`, `DB_UNSAFE_PRIVILEGED_ROLE`, `DB_<NAME>_*` and
the TLS rules. That resolves the earlier "framework reads no DB_MIGRATION_* key" gap for
Docker-mode PostgreSQL.

## Done
- `src/templates/env.ts`:
  - every setup (Docker MySQL/PostgreSQL/SQLite, SQLite without Docker, your own server) lists
    all 18 default-connection keys, with values that need no server or empty; secrets stay empty
    here and are filled into `.env` only by the secrets step;
  - Docker PostgreSQL: `DB_USERNAME` = the plain app role, `DB_MIGRATION_USERNAME` = the owner
    role, `DB_MIGRATION_PASSWORD` a generated secret: exactly the keys
    `docker/initdb/create-roles.sh` creates the roles from (now read by the framework too).
    Docker MySQL and your own server: `DB_MIGRATION_*` empty with a comment (migrations use
    `DB_USERNAME`). Docker keeps `DB_SSLMODE=disable` (allowed outside production; the comment
    says production needs TLS or `DB_UNSAFE_NO_TLS`);
  - `TRUST_PROXY=0` (empty stops the boot) and a Redis section (13 keys, `REDIS_PREFIX` empty,
    heading says `@strutvane/redis` is needed: `node strut add redis`);
  - `EnvVar.comment`: a one-line comment written above an appended key (line breaks folded).
- `src/steps/sqlite-fallback.ts`: "Continue without Docker (SQLite)" keeps the database keys
  listed with values that need no server (the old value stays as a comment above); only the
  Docker-only keys are commented out. "Use my own server" now writes the owner-role keys empty
  instead of commenting them out.
- Tests: `test/env-keys.test.ts` (new, 15): every key (the vendored skeleton's config reads + the
  framework's + Redis') set exactly once in `.env` and `.env.example` for 6 setups; no secret in
  the example; TRUST_PROXY/timeouts/opt-outs/Redis values; Docker PostgreSQL owner/app roles
  match compose + init script; owner-role keys empty with a comment elsewhere.
  `test/fixtures/framework-env-keys.ts` (copy of the skeleton's list, with sources).
  `recovery-and-resume.test.ts` and `own-server.test.ts` updated (keys listed, not commented).
- Not here: the commented `DB_<NAME>_*` example and the per-key comments come from the skeleton's
  `.env.example`. The vendored copy (ea31741) predates them, so they appear once the pin moves
  (`npm run vendor:skeleton -- --ref <commit>`). Until then the installer appends the missing
  keys itself (with short comments), which is why its tests pass on the old pin.
- Mail: the installer still writes `MAIL_MAILER/HOST/PORT` (for Mailpit); no package reads them
  yet (the framework's Mail arrives in 0.3). Left as they were.

## Results (#132; this agent, coordinator re-run pending)
- Env-related files (`env-keys`, `env-and-templates`, `skeleton-render`, `own-server`,
  `recovery-and-resume`, `generated-files`, `printed-commands`) 3x: 137/137 each time.
- Full gate once (`npm ci` OK, `npm run ci`): lint + typecheck green; tests **569 passed,
  4 failed, 4 skipped**; exit 1. All 4 failures are `docker.e2e.test.ts`: `npm install` inside
  the app container hits its limit, because Docker containers on this machine can't reach the npm
  registry (checked twice: `fetch('https://registry.npmjs.org/-/ping')` from a `node:24` container
  gives `ECONNRESET`, from the host HTTP 200); the production-image test's host install was also
  killed under that load. Its containers were removed. `own-server.e2e.test.ts` passed in this
  run.
- Everything except `docker.e2e.test.ts`, with coverage: **569 passed, 3 skipped**, coverage
  93.74 / 86.79 / 95.37 / 94.5 (thresholds met); `npx tsdown` build OK.
- Docker mode still needs a green run on a machine whose containers reach the npm registry.
- Changeset `.changeset/env-keys.md` (patch, like the release's others).

---

# NEXT.md: create-strutvane `release/0.2.0-next.3`: commands that really exist (2026-11-27, UNCOMMITTED on 1a790ae)

Follow-up from framework `v2/app-runtime` cd6f01e ("what other repos must change"): the installer
RAN `node strut db:prepare` (own-server path) and PRINTED `node strut docker:prod`; neither exists
in the framework, so "your own database server" installs always failed. All changes below are
uncommitted: the office git identity was active, so the lead said no commits or pushes today.

## Done
- `src/steps/database.ts`: your own server is now only CHECKED. TCP probe (unchanged), then
  `node strut migrate:status --json` (a real framework command; it opens the connection `migrate`
  uses). Exit 0, or an envelope without `error` (drift) = connected. Otherwise, fail closed:
  - missing database, or a MySQL login without rights on it (`Unknown database`,
    `Access denied ... to database`, PostgreSQL `does not exist`) -> `database-sql` (exit 2,
    Retry / Skip / Stop) with the exact SQL for the app's AND the test database;
  - refused login (`Access denied for user`, `password authentication failed`, `pg_hba.conf`) ->
    `database-connection` ("Change the connection details");
  - anything else -> `command-failed` with the framework's message and the log path.
  Screen output and the log are redacted (DB_PASSWORD, DB_URL, the URL's password raw/decoded).
  PostgreSQL + teams: a warning that RLS skips superusers/BYPASSRLS roles.
- `src/steps/own-server-check.ts` (new): envelope reader, failure classifier, `createDatabaseSql`
  (MySQL `CREATE DATABASE IF NOT EXISTS ... utf8mb4` + `GRANT` for a non-root login, to the exact
  account the server named; PostgreSQL `CREATE DATABASE "x" [OWNER "user"]`; every name quoted).
  The real messages were captured on 2026-11-27 by running the real framework (packed from
  `v2/app-runtime`) against MySQL 8.4 and PostgreSQL 18 containers.
- Behaviour removed (the framework has no equivalent): creating the databases, creating the
  PostgreSQL owner/app roles (and writing DB_MIGRATION_* for own servers), MariaDB detection
  (`DB_CONNECTION=mariadb`; the framework reads MariaDB through `mysql`). The login you typed stays.
- `docker:prod` hints removed from the generated README, `deploy/README.md` and `Dockerfile`
  header ("yours to edit; nothing regenerates them").
- `test/printed-commands.test.ts` (new): every `node strut <cmd>` in `src/` string/template
  literals, plus every spawned `['strut.js', cmd]` / `runStrut(ctx, [cmd])`, must be a framework
  command, an auth command or a `strut.js` command. Lists: `test/fixtures/framework-commands.ts`
  (framework: copied from `node strut help --json`, v2/app-runtime cd6f01e; auth: 0.2.0-next.2
  `src/commands.ts`); strut.js commands are read from the vendored skeleton. `db:prepare` and
  `docker:prod` may never appear.
- Stand-in framework (`test/fixtures/packages/strutvane-framework`): `db:prepare` and its
  `prepareDatabase` removed; `migrate:status [--json]` added with the real envelope shape.
- Tests: `own-server-check.test.ts` (new, 10), `own-server.test.ts` (rewritten describe, 8 cases),
  `own-server.e2e.test.ts` (rewritten for check-only: missing DB -> SQL -> admin runs it ->
  `--resume` finishes, for MySQL root, MySQL limited user with GRANT, PostgreSQL; wrong password;
  MariaDB; DB_URL). Changeset `.changeset/own-server-check.md` (patch, like the release's other
  changesets; CLAUDE.md says `minor` before 1.0, coordinator to decide). CLAUDE.md updated.

## Results (2026-11-27, this agent; coordinator re-run pending)
- `npm ci` OK. `npm run ci` once in full: lint + typecheck green; tests **548 passed, 4 failed,
  10 skipped** (exit 1, so the build step did not run in that run). All 4 failures are
  environmental, in files this change does not touch or in container start-up:
  - `docker.e2e.test.ts` (4): Docker-mode `npm install` inside the app container hit the 600 s
    limit, and the production-image build failed with npm `ECONNRESET` to registry.npmjs.org.
    Checked by hand during the rerun: from inside the app container,
    `fetch('https://registry.npmjs.org/-/ping')` fails with `ECONNRESET` (DNS resolves), so Docker
    Desktop's containers can't reach the registry from this machine right now. The rerun of that
    file was stopped for that reason and its containers removed.
  - `own-server.e2e.test.ts` (6 skipped in that run): its `beforeAll` failed because the MariaDB
    container exited under load ("container ... is not running").
- Reruns: `own-server.e2e.test.ts` alone **6/6 passed** (twice: before and after the gate).
  Everything except `docker.e2e.test.ts` with coverage: **554 passed, 3 skipped**, coverage
  93.65 / 86.79 / 95.34 / 94.48 (thresholds 90/90/85/90 met); `npx tsdown` build OK.
- Docker mode itself is unchanged by this work; it still needs a green run on a machine whose
  Docker containers reach the npm registry.

## Known gaps NOT fixed here (need the owner's decision)
- The installer still prints three commands no package has: `node strut user:password <email>`
  and `node strut token:create` (auth 0.2.0-next.2 has `auth:user:create`, `auth:migration`,
  `tenant:create`, `tenant:member:add` only) and `node strut install:teams` (generated
  `config/tenancy.ts` comment; no `install:*` command exists anywhere yet). They are pinned in
  `NOT_PROVIDED_YET` in `test/printed-commands.test.ts`; the test fails when a new one appears or
  one of these goes away.
- Docker mode with PostgreSQL writes `DB_MIGRATION_USERNAME/PASSWORD` and connects the app as a
  plain role, but the framework (v2/app-runtime) reads no `DB_MIGRATION_*` key: migrations would
  run as the plain app role. Not touched here (Docker path); needs a framework or installer
  decision.
- The framework reports driver errors from `migrate:status` as `internal_error` with "report the
  bug" (a framework UX item: stable codes for "database missing" / "login refused" would let the
  installer stop matching server messages).
- The vendored skeleton (ea31741) still has `local: storage/app` in `config/filesystems.ts`, which
  the new framework refuses at boot. Fixed in the skeleton (uncommitted, `fix/tenant-role-scopes`);
  move the pin with `npm run vendor:skeleton -- --ref <commit>` once that is committed and pushed.

## How to verify
```bash
npm ci
npm run ci
npx vitest run test/own-server.e2e.test.ts   # needs Docker with Linux containers
```

---

# NEXT.md: create-strutvane `fix/tenant-role-scopes` (2026-11-25)

Compatibility with `@strutvane/auth` 0.2.0-next.2 (auth branch `fix/hardening-2026-11-20`): a role
map entry without a `scope` is a platform role, team roles say `scope: 'tenant'`, a team's
creator holds the reserved `owner` role, `admin` is platform-only.

## Done
- `src/templates/auth-roles.ts` (new): `authRoleMap(options)` builds the role map from the
  starting roles (question 10) and the teams answer (question 11). Every role states its scope.
  Teams off: all starting roles `global`, no `owner`. Teams on: `admin` is the only `global`
  role; `owner` (`['*']`) and the other starting roles are `tenant`. Permissions follow hub
  docs/07 §2.7 (admin `*` + exact user grants; member view/create + own update/delete; viewer
  view). `manager` is not defined in docs/07: here it is view/create/update/delete on any
  non-excluded record (a choice for the lead to confirm). `wildcardExclude` is docs/07 §4.4's
  complete list; `newModelDefaults: 'inherit-role-patterns'`; `defaultRoles: []`.
  `ROLE_PRESETS` moved here from `app-files.ts`.
- `configAuth` writes that map into `config/auth.ts`, with a comment on scopes, `owner` and
  `admin` (teams-on and teams-off variants). `config/permissions.ts` now says the roles live in
  `config/auth.ts`.
- `AUTH_RANGE` is `^0.2.0-next.2` (with next.1 a team's creator would hold `admin`, a platform
  role there, and get no team grants). **This installer can only be released after auth
  0.2.0-next.2 is on npm.**
- Tests: `test/auth-roles.test.ts` (auth's boot rules mirrored, property test over presets x
  teams, the generated file and comments); `generated-files.test.ts` range updated.
- Checked once by hand (not in CI): every generated map (teams x presets x email/magic-link)
  compiles with auth `fix/hardening-2026-11-20` (da3c6f5) `compileRoleMap`, `partitionRoles`,
  `engineConfigFrom` and `defineAuthConfig`; with teams, platform roles = [admin] and tenant
  roles = [owner, ...]; admin gets no grants inside a team and members none outside.
- Changeset: `.changeset/tenant-role-scopes.md` (patch, pre `next`, as the coordinator asked;
  CLAUDE.md says changesets are `minor` before 1.0, so the coordinator may want it changed).

## Next
- **Move the skeleton pin** once skeleton `fix/tenant-role-scopes` is merged: `npm run
  vendor:skeleton -- --ref <merged skeleton commit>` (never hand-edit `skeleton/`). The vendored
  template's `config/auth.ts` is overwritten by `configAuth` in every app, so apps are already
  right with the old pin; the move only keeps the vendored copy (and its auth range
  `^0.2.0-next.2` in `skeleton.json`, which `AUTH_RANGE` overrides anyway) in step.
- Hub docs/07 §4.4 still says a role's default scope is `'any'`; auth next.2 made it `'global'`.

## How to verify
```bash
npm ci
npm run ci        # 3x
```

---

# NEXT.md: create-strutvane `v2/installer`

Branch progress for the switch from inline templates to the vendored strutvane-skeleton
(skeleton repo `INSTALLER.md` is the spec). Status words: done, half-done, next.

## Decisions (decided 2026-11-18, coordinator recommendation)

1. The skeleton owns the `users` table; `@strutvane/auth` ships its own tables as normal migrations.
2. The installer vendors the skeleton at build time: a committed copy in `skeleton/`, pinned to one
   ref, refreshed only by `npm run vendor:skeleton`, checked by `test/vendored-skeleton.test.ts`.
3. The app lives under the skeleton's `template/`, with lowercase folders.
4. `.env.example` stays production-safe (`APP_ENV=production`, `APP_DEBUG=false`, no secrets); the
   installer writes the local values into `.env` only.
5. The first-admin seeder imports `createFirstAdmin` and `FirstAdminError` from `@strutvane/auth`
   (0.2.0-next.1, the floor the installer pins: `AUTH_RANGE`). `first_admin_exists` is skipped
   (seeding re-runs); every other refusal fails the seed; setup's password comes from
   `STRUT_SEED_ADMIN_PASSWORD`, and a generated `oneTimePassword` is printed once. The migrate step
   runs `node strut auth:migration` before `migrate --seed` for apps with sign-in, so auth's
   migrations are app files committed with the first commit. Tested by running the generated
   seeder for real against a stand-in with auth's contract, and end to end (stand-in auth with the
   real migration names, `user_roles`). (Coordinator request 2026-11-19.)

## Progress

- done: vendoring (14722fe): script, `skeleton/` copy, `skeleton/vendor.json`, vendoring check.
- done: rendering from the skeleton (62bbf28); tests updated and new tests (b15070e); then the
  `vitest.config.ts` fix, the framework integration test, README, CLAUDE.md, changeset, readiness.
- Removed inline templates: `templates/strut.js`, `.npmrc`, `.gitignore`, package.json, README,
  bootstrap, routes, health controller and test, `configApp`, `CONFIG_DATABASE`, `CONFIG_CORS`
  (+ `CORS_ORIGINS`), `config/cache.ts`, `config/filesystems.ts`, user model/policy/factory,
  migrations, UI/design/theme files, `SAMPLE_DATA_SEEDER` (the skeleton's `user.seeder.ts` is the
  sample data now: called when sample data = yes).
- Kept (installer-only): `.env` (merged onto the skeleton `.env.example`; `localOnly` keys),
  `strutvane.json`, compose, opt-in Dockerfile / `.dockerignore` / `.devcontainer`, CI, editor
  files, `AGENTS.md`, `deploy/README.md`, answer-only configs (api, mail, security, monitoring,
  permissions, ai), `configAuth` / `tenancyConfig` generators, admin seeder, browser test, and
  the README sections for Docker mode / sign-in / deploy (appended to the skeleton README).
- The 7 bugs of INSTALLER.md §5 are fixed and each has a class-wide test
  (`test/skeleton-render.test.ts`, "INSTALLER.md §5" block); the real e2e also proves 4 and 5.
- Also fixed: `git` step refused to commit `storage/**/.gitignore` (the skeleton's folder keepers);
  the Dockerfile now runs `node strut start` from the sources (+ `dist/`).

## Follow-ups for other repos (found here, not fixed here)

- **skeleton**: (a) a full-stack app's `npm test` finds no tests because Vitest reads
  `vite.config.ts` (root `resources/ui`); the installer writes a `vitest.config.ts` for now; move it
  into the skeleton. (b) `app/policies/user.policy.ts` default-exports a class; the real framework's
  `node strut registry:build` refuses it ("must be a call to definePolicy(...)"). (c) `config/ui.ts`
  does not take appearance / languages / pwa / liveUpdates; the installer edits those lines
  (`uiConfig`); make it an `answers` file or add placeholders. (d) Docker-mode, mail, first-admin
  and AI keys are still appended by the installer (INSTALLER.md §3).
- **framework**: `strutvane.compat ^0.1.0-next.0` makes its own CLI drop its commands
  ("does not provide node strut migrate"; `doctor`: "requires Strutvane ^0.1.0-next.0"). Being
  fixed on `fix/release-0.2`. The integration test skips on exactly this.
  Verified 2026-11-18 against a tarball packed from `fix/release-0.2` at 2492d9f (compat ^0.2):
  the generated SQLite API app installs it and `node strut migrate` creates `users` and
  `migrations` (test passed). Again on 2026-11-18 against `fix/release-0.2` at f658430 (all 5
  framework blockers fixed): passed. Against `main` 6dfc239 it skips (compat ^0.1). Both releases
  still refuse the skeleton `user.policy.ts` in `node strut registry:build` (skeleton follow-up b).
- **auth**: done in 0.2.0-next.1 (`createFirstAdmin`, `FirstAdminError`, `auth:migration`); the
  installer uses it (see item 5).
- **skeleton**: its `package.json` should carry `"allowScripts": { "fsevents": false }` itself
  (macOS: Vite/Vitest pull in fsevents, and strict-allow-scripts fails every rebuild with scripts
  on). Until then the installer adds it (`REFUSED_INSTALL_SCRIPTS`, `appAllowScripts`; the
  skeleton's own entries win). Found on macOS CI, 2026-11-19.
- **tooling**: the synced `check-package.mjs` (R5) refuses test folders/files in a tarball, which
  also hits template payload; the installer stores the app's tests as `_tests/…/*._test.ts` (like
  `_gitignore`). An allowlist for template folders in tooling would make that unnecessary.
- **installer (later)**: the cache question still says "Database (no extra service)"; it maps to
  `CACHE_STORE=file`. Relabel when the question wording is next touched. There are no CSRF or
  maintenance questions to wire.

## Pinned skeleton

Pinned to commit `ea317419597007d1a23189320a56e4958605142f` (`v2/skeleton`, pushed). No tag yet.

Once strutvane-skeleton tags `v0.2.0-next.0`:
`npm run vendor:skeleton -- --repo <skeleton clone> --ref v0.2.0-next.0`, run the gate with
`STRUT_SKELETON_REPO=<clone>`, commit `skeleton/`. (A skeleton fix for the follow-ups above means
a new pin anyway.)

## Gate status (fix/macos, 2026-11-20)

- Branch `fix/macos` (from main cc34ddb): the two macOS CI failures of release run 44578775297.
  1. Generated apps refuse fsevents' install script (`"fsevents": false`, name-only;
     `REFUSED_INSTALL_SCRIPTS` + `appAllowScripts`). Proven with real npm 11.19 and the real
     fsevents 2.3.3 resolved for darwin (`test/install-scripts.e2e.test.ts`, runs on every OS).
  2. The forwarding tests compare real paths (/var vs /private/var), plus a symlinked-folder test.
- Windows gate (code at 8dcea2b), 7 runs on a heavily shared machine: 3 green (run 3, and after a
  plain `npm ci` B1 and B3: 531 passed / 3 skipped each), 4 failed for environmental reasons,
  none in the changed code:
  - run 1: "Port 3001 is in use" (another process took the dev port between setup and
    `node strut dev`);
  - run 2: network outage (ENOTFOUND, registry timeouts everywhere);
  - B2: a throw-away MariaDB container exited before it was ready (own-server e2e; other
    sessions had many database containers running);
  - B4: the e2e first run's `npm install` exceeded its 240 s timeout (B4 took 30 minutes in all).
  Not yet 3 consecutive green runs: re-run the gate 3x when the machine is quieter.
- Linux container (node:24, full suite): 522 passed / 12 skipped (Docker suites skip there).
- macOS itself is only checked by GitHub CI after a push.

## How to verify

```text
npm ci
STRUT_SKELETON_REPO=<skeleton clone> npm run ci
# optional, real framework:
STRUT_FRAMEWORK_TARBALL=<framework .tgz from npm pack> npx vitest run test/framework-integration.test.ts
```
