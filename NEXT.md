# fix/acceptance-flags: create-strutvane acceptance fixes (2026-12-15)

Branch off `origin/main` 3340c9c (0.5.2); `origin/main` 784b659 (0.5.3, PR #22) merged in
(8984e2c, one conflict: NEXT.md). Fixes from hub
`packages/_work/_acceptance/ACCEPTANCE-2026-12-15-nodocker-api-teams.md`: B-14, B-15, B-20,
B-21, B-22, B-23, plus `DOCKER_CLI_HINTS=false`. Versioned 0.5.4 (74dc735).

## Done (tests: `test/acceptance-1215.test.ts` unless noted)
- **B-20** `--sign-in none` refused with its plan (`NO_SIGN_IN_PLAN`, `OptionChoice.notYet` in
  question-registry.ts): not offered in the question, flag refused (also `--auth none`), not
  unlocked by `--preview-catalogue`, listed under "Not available yet" in `--help`. Projects made
  with it earlier still resume (options.ts still resolves `auth: 'none'`). Tests: questions.test.ts,
  generated-files.test.ts.
- **B-14** `permission-denied` kind in own-server-check.ts (PG 42501 database/schema, MySQL 1142),
  `grantSql` (PG: `ALTER DATABASE … OWNER TO …`; MySQL: `GRANT ALL PRIVILEGES ON db.* TO acct`),
  `steps/database-rights.ts` `permissionFailure` used by the database step and the migrate step.
  The login named is the migrations' (`DB_MIGRATION_USERNAME`, else `DB_USERNAME`).
- **B-15** `retryHint` (types.ts): "choose Retry" only with a terminal; RLS warning from
  `node strut security:check --json` (`database-role:*` finding: pass → silent, warn → its detail,
  unknown → the hedge); `withCurrentConnection` (finish.ts) for the repeat command.
- **B-21** `repeatedFlagProblems` (args.ts, parseArgs tokens); unknown flag → "did you mean";
  `givenNameProblem` (main.ts) + `suggestProjectName` (validate-name.ts); no derived admin-email
  error for a bad name (options.ts).
- **B-22** `project-target.ts` (`.`, `./`, `.\`); `.git`-only folders count as empty and rollback
  keeps pre-existing entries (write-files.ts); the name prompt accepts `.`.
- **B-23** `cdCommand`/`cdOf`: summaries `cd` relative to the user's cwd (none inside the
  project, e.g. a clone with another folder name). Root cause fixed in strutvane-skeleton
  `fix/setup-release-age` (PR skeleton#19): `strut.js setup()` runs `npm pack
  create-strutvane@<recorded>` (honours `min-release-age-exclude`) then `npm exec` of the tarball
  (npm 11.19's `npm exec` age-checks a registry name WITHOUT the exemptions). Vendored here at
  3584ee6 (aa1afbf); `test/strut-forwarding.test.ts` follows. Proof against the real registry in
  the skeleton's NEXT.md (old: notarget; new: installer starts; `@clack/prompts` still refused
  with a huge window, so the third-party guard stays).
- **Docker hints**: `CHILD_ENV` in spawn.ts gives every spawned program `DOCKER_CLI_HINTS=false`
  (children such as `node strut` inherit it); test in windows-safety.test.ts (101612e).

## Must happen before merge
- skeleton#19 merged, then `npm run vendor:skeleton -- --ref <skeleton main sha>` here (the
  vendored ref is a branch commit until then), gate again.

## Not done here (other repos)
- Docs: remove the "fresh clone in the first day" caution (`npm_config_min_release_age=0`) from
  docs `versions/0.5.x/installation.mdx` once 0.5.4 is live.
- B-20 for real needs @strutvane/auth: token-only mode + a token-create command (PR description).
- B-14 framework side: map SQLSTATE 42501 to a `database_permission_denied` problem (PR text).

## Gate
GATE_PLACEHOLDER

## How to verify
`npm ci && npm run ci` (Docker running → docker.e2e and own-server.e2e run for real). Quick
proofs from source (`node src/cli.ts …`, exit 1, nothing written): `--sign-in none`,
`--db sqlite --db postgres`, `--dbb` (did you mean --db), `MyApp` (use "myapp"), `.` in a folder
named `MyFolder`.
