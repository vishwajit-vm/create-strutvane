# fix/0.5.1-acceptance: create-strutvane 0.5.1 (2026-12-13)

Branch off `origin/main` 59e2f5c (0.5.0). Fixes from the 2026-12-13 acceptance runs (hub
`packages/_work/_acceptance/ACCEPTANCE-2026-12-13-no-docker.md` and `-docker.md`) plus the lead's
Docker-mode retry-loop report. Changeset `acceptance-0-5-1.md` (patch), `changeset version` run
(0.5.1), package-lock root version lines 3 and 9 bumped. PR to `main`, not merged.

## Done (tests in brackets)
- **N-06** picked add-ons installed by setup: `src/add-ons.ts`; migrate step runs
  `node strut add <pkg> --yes [--providers …]` first; Ready box: one "Add-ons" line, no "Finish"
  lines (`test/ready-addons.test.ts`). **D-12** social login gets `--providers`.
- **N-07** inspector 0.2.0, observability 0.1.2, queue-dashboard 0.1.0 marked available in
  `src/data/catalogue.json` (hand-edited from `npm view`, 2026-12-13); long descriptions are
  shortened for display (`catalogue/text.ts` `shortenForDisplay`, source limit 300) instead of
  refusing the entry; `test/fixtures/npm-released.ts` + "offers every add-on released on npm"
  test, and an opt-in live check (`STRUT_E2E_REGISTRY=1`, passed 2026-12-13). With observability
  offered, the Monitoring question (otel → observability + health) is now asked (`availability`).
- **N-09** admin seeder prints the OTP only when `stdout.isTTY` and not `CI`; else the
  `auth:user:password` command (`test/acceptance-0-5-1.test.ts`).
- **Retry loop**: Retry hint says "unchanged"; identical repeat → plain message with the log and
  `node strut doctor` ("once npm has installed the dependencies" before the install step), Retry no longer pre-selected (`recovery-and-resume`, `acceptance-0-5-1`).
- **N-03 (installer part)**: MySQL stays default; test that both MySQL paths write every DB_* key
  `config/database.ts` reads. No code change was needed.
- **D-08** Docker database step `everyRun` (compose up on every setup). **D-09** compose
  `POSTGRES_USER: postgres` + `PGDATABASE` so db:shell's psql finds its login. **D-11** `redis`
  (redis:8-alpine) / `meilisearch` (getmeili/meilisearch:v1.16) services, REDIS_HOST /
  MEILISEARCH_HOST in .env; Ready box says how to switch CACHE_STORE to redis. **D-16** unknown
  `--features` lists the pickable ids. **D-21** unfinished box explains npm's "npm error code 2".

## Not here (other repos)
- **skeleton** (`template/strut.js`, `package.json`, README): D-01 forward `--password-env`
  names with `-e NAME`; D-04 stop the in-container dev server with the forwarder (or say
  `services:down` in the port-in-use hint); D-05 `test`/`typecheck` through the container in
  Docker mode; D-09 make `DB_SHELL.pgsql` explicit (`-U postgres "$PGDATABASE"`); D-15 README
  ports. Then `npm run vendor:skeleton` here.
- **framework**: D-14 print APP_URL instead of 0.0.0.0 in containers.
- **auth**: N-17 `tenant:*` commands are registered even with `teams: false` (the installer
  writes `teams: false` correctly); D-12 bind `SocialAccountsToken` when auth is present (or
  social-login).
- **hub catalogue tool**: shorten long manifest descriptions like the installer (else the next
  rebuild hides the three packages again).

## Verify
`npm ci`, then `npm run ci` (3x on a quiet machine before merging).
