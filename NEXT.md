# fix/acceptance-flags: create-strutvane acceptance fixes (2026-12-15)

Branch off `origin/main` 3340c9c (0.5.2). Fixes from hub
`packages/_work/_acceptance/ACCEPTANCE-2026-12-15-nodocker-api-teams.md`: B-14, B-15, B-20,
B-21, B-22 and the installer side of B-23. Patch changeset `acceptance-flags.md`;
`changeset version` NOT run (the coordinator merges `fix/multi-project-docker` first, then
rebases this branch). Files the other branch owns were not touched (steps/compose.ts,
docker-leftovers.ts, installed-versions.ts, templates/compose.ts, templates/env.ts, names.ts,
skeleton/).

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
- **B-23 installer side** `cdCommand`/`cdOf`: summaries `cd` relative to the user's cwd (none
  inside the project, e.g. a clone with another folder name).

## Not done here (other repos)
- **B-23 root cause is in the skeleton's `strut.js` `setup()`** (vendored copy not edited): see
  the PR description for the exact replacement (npm pack, then npm exec of the tarball).
- B-20 for real needs @strutvane/auth: token-only mode + a token-create command (PR description).
- B-14 framework side: map SQLSTATE 42501 to a `database_permission_denied` problem (PR text).

## How to verify
`npm ci && npm run ci`; proofs: pack the branch, create with `.`, `--sign-in none`, and the
teammate clone with a high `min-release-age` (PR description has the commands and results).
