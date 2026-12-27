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

## Status
- [ ] RFC read and followed
- [ ] installer kits
- [ ] framework production guard
- [ ] gates 3x, security review, PRs
