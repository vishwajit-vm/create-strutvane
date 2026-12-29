# feat/auth-choice: choose an auth kit when creating an app

Branch off `origin/main` 60b08dc. Asked by the project lead on 2026-12-27 ("DO IT"; scope widened
the same day to five kits). Design source: hub RFC "Optional auth and account recovery"
(`rfc/auth-optional-recovery`). Other agents own `fix/setup-failures-25`,
`fix/framework-058-codes-28` and `feat/strata-default`: this branch stays merge-friendly with them
(new code in new files, small edits elsewhere).

## Goal
`--auth-kit none|api|headless|basic|full` (and the question "Which auth kit?"):

| kit | Laravel analogue | @strutvane/auth | admin screens |
|---|---|---|---|
| `none` | (no starter kit) | no | no |
| `api` | Sanctum | yes: tokens + SPA session | no |
| `headless` | Fortify | yes: sign-in routes, reset, verify, 2FA | no |
| `basic` | Breeze | yes: sign-in, register, reset, verify | yes |
| `full` (default, Recommended) | Jetstream | yes: today's defaults | yes |

## Code map: every place that assumes auth is present (on origin/main 60b08dc)

### Installer (`src/`)
- `question-registry.ts` row 5 `auth` (`--sign-in email|magic-link|none`): `none` is `notYet`
  (`NO_SIGN_IN_PLAN`, acceptance B-20). Rows 6–11 (`security`, `social`, `apiAccess`, `roles`,
  `teams`) use `when: hasSignIn`; row 8 `sso` uses `teamsOf`. Rows 2–4 (`stack`, `design`, `ui`)
  decide the admin screens; `ui: blank` renders the same `StrutvaneApp` as `admin` (skeleton has
  no blank variant), so "no admin screens" means "no UI" (`stack: api`).
- `options.ts`: `DEFAULTS` (auth `email`, security `2fa`+`verification`, apiAccess `tokens`,
  teams `false`), `authOf`/`hasSignIn`/`hasPasswords`/`teamsOf`/`stackOf`/`hasUi`;
  `resolveOptions` rules: `signInList`, `resolveApiAccess` (no sign-in forces `tokens`),
  `resolveAdminEmail`, roles/teams refusals that say "use --sign-in email".
- `args.ts` `RENAMED_FLAGS`: old `--auth` maps to `--sign-in` (decision #120). npm 11.19 drops
  `--auth <x>` before `--` silently (re-checked 2026-12-27: "invalid config auth-type"), so the
  kit flag cannot be `--auth` alone.
- `swallowed-flags.ts`: watches every registry flag under `npm_config_<flag>`.
- `templates/project.ts`: `packagesFor` (registry `packages`), `signInSection` (README).
- `templates/app-files.ts`: `configAuth` (features from answers), `apiConfigComment` +
  `config/api.ts` (`requireToken: auth === 'none'`), `config/permissions.ts` (with roles),
  `databaseSeeder` (AdminSeeder with sign-in), `ADMIN_SEEDER`.
- `templates/auth-roles.ts`: role map (throws without roles).
- `templates/env.ts` `auth()`: `SEED_ADMIN_EMAIL` with sign-in.
- `steps/migrate.ts`: `node strut auth:migration` with sign-in; admin password shown once.
- `finish.ts` `readyLines`/`tokenLine`/`passwordLine`: admin, password, token lines; "no sign-in"
  line says "every request needs an API token (no command creates one yet)".
- `main.ts`: typed admin password check.
- `version.ts` `CORE_TRAIN`/`CORE_RANGES`/`AUTH_RANGE`, `catalogue.ts`: auth is core train
  (always available), never an extra.
- `skeleton/app.ts` `skeletonAnswers`: passes `auth` (sign-in mode) to the skeleton.

### Skeleton (`strutvane-skeleton`, vendored in `skeleton/`)
Already renders `auth: none` (no `config/auth.ts`, no auth provider, mailer or seeder, no
`@strutvane/auth` dependency). `ui` and `auth` are independent: `ui: admin` + `auth: none` renders
an admin UI whose sign-in calls go nowhere. No change needed for the kits if the installer never
combines a UI with "no sign-in" (see the guard below).

### Framework / ui (admin serving)
- `framework src/runtime/server.ts` `startApplication`: serves `dist/web` when it holds an
  `index.html` (`node strut start`) or Vite (`dev`); `checkServeGuards` runs after boot, before
  the port opens. Nothing checks that sign-in exists. The data API stays deny-by-default
  (policies, actor `null` without auth), but the UI shell is served to anyone.
- `@strutvane/ui` always calls auth's endpoints (`core/session-client.ts`, `react/SignIn.tsx`).
- Auth identifies callers through an `HTTP_HOOKS.request` handler; there is no container token
  that says "sign-in is installed".

## Status (2026-12-28)
- [x] RFC-0030 read (hub#78, branch `rfc/auth-optional-recovery`) and followed, with the differences below
- [x] installer kits: `src/auth-kits.ts` (the one kit table), `src/auth-kit-features.ts` (adapter), question `authKit`, `--auth-kit`, `--auth <kit>` (after `--`), `config/auth.ts` from the kit switches, none kit without auth
- [x] tests: `test/auth-kits.test.ts` (every kit: packages, files, migrate steps, Ready box, README, flags, refusals, resume of old projects)
- [x] existing tests updated; e2e for --auth-kit none and headless (test/e2e.test.ts; full is the default run). Local runs under the CPU cap: every non-e2e file green across runs (last full pass 825/856 before the final fixes, then the 7 failing files 351/353 + design 18/18), kit e2e 2/2. Full verification: GitHub CI
- [x] security review: teams switch now follows the answer, kit default from stored answers; a "none allows all in local" finding applies only to the v1 createHttpApp path (generated apps use the v2 Application, where generated resources refuse without a provider)
- [x] auth 0.5.7 published (npm `latest`, gitHead 2ca1122, Release v0.5.7). 2026-12-28: merged origin/main
  (de57f79: test hygiene, framework 0.5.8 codes, Biome 2.6.12; only NEXT.md conflicted, this
  branch's kept), `AUTH_RANGE` and `MINIMUM_VERSIONS` auth raised to `^0.5.7`/`0.5.7`,
  `@strutvane/auth` 0.5.7 pinned as a devDependency (its framework peer brings three esbuild
  install scripts, approved in `allowScripts` like ui/auth/charts), contract test
  `test/auth-kit-contract.test.ts` (keys, kit names, default, every kit × answer, screens, marker
  line in the published `dist/commands.mjs`), `auth:recover` added to the command fixture (published,
  not printed yet), changeset moved to patch (0.5 line convention), README no longer claims the
  unreleased framework guard. PR marked ready.
- [ ] follow-ups: print `node strut auth:recover` in the Ready box / README (RFC-0030 §5) now that
  it is published; the framework guard (framework#73) once released
- framework guard: separate PR, framework `feat/admin-requires-auth`

## Adapter and its contract test (done 2026-12-28)
`src/auth-kit-features.ts` mirrors auth#45 (`feat/auth-kits` 1497afa, `src/kits.ts`): `kitFeatures(kit, {registration, teams, method})` and the marker line. The installer may not import auth at run time (B8), so the adapter stays; `test/auth-kit-contract.test.ts` compares it with the published `@strutvane/auth/kits` (devDependency, pinned 0.5.7), and `AUTH_RANGE` is `^0.5.7` (passkeys on in `full` needs auth's `passkeysFromAppUrl`).

## Where this differs from RFC-0030
1. `--auth` is swallowed by npm before `--` (npm 11.19, decision #120), so the primary flag is `--auth-kit`; `--auth <kit>` works after `--` or with npx/node, with a rename notice.
2. §3.1 allows `none` + the admin UI after a confirmation: refused here (ui has no auth detection yet, rollout step 5); the none kit is API-only.
3. §3.2 `install:auth` on a none app also needs `config/auth.ts` registered in `config/index.ts` (auth's `assertAuthConfigLoaded`): the README of a none app says so; auth should do it itself.
4. The full kit now turns on passkeys and browser sessions (auth's preset), which changes today's default.
5. `auth:recover` is not printed anywhere yet: it is not published, and `test/printed-commands.test.ts` refuses unknown commands.
