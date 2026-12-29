<div align="center">

# create-strutvane

**Start a new Strutvane app in one command. It asks how you want it set up, then writes the project, generates secrets, picks free ports, starts the database (your own server or Docker), installs, migrates, seeds and makes the first commit.**

[![npm](https://img.shields.io/npm/v/create-strutvane?label=npm)](https://www.npmjs.com/package/create-strutvane)
[![Status: pre-1.0](https://img.shields.io/badge/status-pre--1.0-orange)](https://github.com/vishwajit-vm/strutvane/blob/main/docs/19-production-readiness.md)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Part of Strutvane](https://img.shields.io/badge/ecosystem-Strutvane-1f3a5f)](https://github.com/vishwajit-vm/strutvane)

</div>

> [!NOTE]
> **0.5, on the 0.5 core train.** This is the v2 installer (Laravel's flow on npm, blueprint 18 §2.1). It releases in lockstep with the core train (framework, auth, ui and the designs, decision #128), and the apps it creates depend on `@strutvane/framework` `^0.5.9`, `@strutvane/auth` `^0.5.7` and `@strutvane/ui` `^0.5.2` (the newest on npm when this installer was released), with the chosen design at `^0.5.0`. Releases before 1.0 are plain 0.x versions published under the `latest` dist-tag (decisions #131, #137), so `@latest` installs the newest one. If a package the app needs cannot be installed, the install step stops with the reason and `npm run setup` finishes later.

## Quick start

```bash
npm create strutvane@latest my-app
cd my-app
npm run dev
```

The summaries print the commands to run next with a `cd` relative to where you are, written for PowerShell or Git Bash (and macOS/Linux shells): a relative folder always starts with `./` (so a name like `3d` stays a path in PowerShell), plain paths are printed as is, and anything else is in single quotes, with "In PowerShell or Git Bash:" before the command. A folder name with a quote, control or bidi character gets no runnable `cd`; the summary names the folder for you to open instead.

It asks **how much you want to decide**: *Recommended* (a few starred questions, sensible defaults for the rest) or *Custom* (every question, grouped). A review screen lists every answer, defaults included, with *Create / Change an answer / Cancel*.

Every question has a flag, so CI (or `--yes`) never needs a prompt:

```bash
npm create strutvane@latest acme -- --stack full --design vivid --sign-in magic-link --teams --db postgres --docker --yes
npx create-strutvane@latest acme --db sqlite --yes            # npx needs no "--"
```

**The look of the UI** is a design package. New apps get **Strata**, the official design (`@strutvane/design-strata`: ink outlines, paper layers, light and dark), unless you choose another: `--design crisp` (quiet, good for dense data) or `--design vivid` (colourful). The question lists Strata first and `--yes` picks it. Apps created before Strata became the default keep their design; `node strut design:use <name>` switches one later.

To create the app in the folder you are in, give `.` as the name (`npm create strutvane@latest .`): the folder must be empty or hold only `.git`, and its name becomes the project name. A flag that takes one value may be given once (`--db sqlite --db postgres` is refused, never "last one wins").

"No sign-in" (`--sign-in none`) is not offered yet: such an app must require API tokens, and without `@strutvane/auth` nothing can create one, so every request would be refused. It returns once `@strutvane/auth` has a token-only mode with a command that creates the first token. For an API that other programs call today, use `--stack api --sign-in email`: public registration stays off, and each user creates personal access tokens.

Every command the installer prints names `@latest`, the only dist-tag npm has for it. `npm create` needs `--` before flags. Without it, npm swallows some of them; the installer notices the traces npm leaves and prints the exact command to run instead. `--help` lists every flag.

## What it does

1. **Writes the project** (all or nothing: a failure leaves no folder behind) from [strutvane-skeleton](https://github.com/vishwajit-vm/strutvane-skeleton), the app template (what `laravel/laravel` is to `laravel/installer`): `app/http/controllers`, `app/models`, `app/policies`, `app/providers`, `bootstrap/app.ts`, `routes/`, typed `config/*.ts` (`defineConfig`), `database/{migrations,seeders,factories}`, `resources/ui`, `storage/`, `tests/`. The installer applies your answers to it and adds only what the template cannot know: `.env`, `strutvane.json`, Docker, CI and editor files, answer-only configs and the first-admin seeder.
2. **Generates secrets** into `.env` (never `.env.example`): `APP_KEY` is the one root secret; database passwords in Docker mode.
3. **Picks free ports** and moves away from any taken between the check and the start.
4. **Starts the database**: your own MySQL, MariaDB or PostgreSQL server (XAMPP, WAMP, MAMP, Laragon, Postgres.app, a local install, a remote or cloud database), Docker (like Laravel Sail: the app, the database and Mailpit in containers), or SQLite. Docker is never required.
5. **Installs** with npm, with no dependency install scripts.
6. **Migrates and seeds**, creating the first admin with a one-time password. It is shown once, at the end, and only in an interactive run: with `--yes`, in CI or without a terminal it is never printed (logs are kept), and the "Ready" summary gives the command that sets one, `node strut auth:user:password <email>`. With `--admin-password type` you type it yourself (`STRUT_ADMIN_PASSWORD` in CI). With sign-in, `node strut auth:migration` first copies `@strutvane/auth`'s migrations into `database/migrations` (they become the app's own files). With the default cache answer (`--cache-store database`), `node strut cache:table` and `node strut queue:table` then write the migrations for the database cache store and queue (skipped when they are already there).
7. **Makes the first git commit**, after checking that secrets and local data are ignored.
8. Offers to run `npm run dev`.

Progress is saved after every step. If one fails, it explains why in plain words and offers a fix (on your own server, a missing database or a login without rights gets the exact SQL an administrator runs once); `npm run setup` continues from the first unfinished step. Exit codes: `0` ready, `1` nothing created, `2` created but setup unfinished, `130` cancelled.

## What the app gets

| File | Why |
|---|---|
| `package.json` | The skeleton's scripts (`npm start` is `node strut start`) with `@strutvane/framework` plus only the packages your answers bring (never `@strutvane/core`, `contracts`, `cli`, `devkit` or `logs`: they were merged into the framework); the database driver pinned exactly; `engines.node >=24.3`; `devEngines` npm `>=11.19`; scripts that all go through `node strut` |
| `.npmrc` | npm's supply-chain guards: `ignore-scripts`, `strict-allow-scripts` (only the `allowScripts` list may run), `min-release-age=1` (except `@strutvane/*`, `strutvane` and `create-strutvane`), `allow-git=none`, `engine-strict` |
| `strut.js` | `node strut <command>`, the project CLI. It runs the framework's `strutvane` program, forwards into the app container in Docker mode, and handles `setup`, `services:*`, `db:shell` and the `npm`/`npx`/`node`/`shell` pass-throughs |
| `strutvane.json` | Every answer (never a secret), committed. `npm run setup` sets up a fresh clone from it (with the exact installer version it records, fetched by `npm pack` so the `.npmrc` exemption applies), and `node strut install:<name>` reads it |
| `.strutvane/local/` | Machine-local state, git-ignored: setup progress, logs, a per-computer Docker override (`env.json`). The rest of `.strutvane/` is generated and committed |
| `config/auth.ts` | The sign-in features you picked (`password`, `emailLink`, `registration`, `emailVerification`, `passwordReset`, `passwordConfirmation`, `twoFactor`, `passkeys`, `apiTokens`, `teams`, `impersonation`), and `passwords.rejectCommon: true` (common passwords are refused, decision #142; `false` turns it off). Not env keys |
| `.env`, `.env.example` | The skeleton's `.env.example` lists every key the config files read, production-safe and without secrets; `.env` gets this machine's values (`APP_ENV=local`, `APP_DEBUG=true`, `LOG_LEVEL=debug`, ports, secrets). Logging channels come from `LOG_CHANNEL`, `LOG_STACK`, `LOG_LEVEL` (ADR-0022). `CACHE_STORE` and `QUEUE_CONNECTION` follow the cache answer that `strutvane.json` records (`database`: the database store and queue) |
| `database/seeders/admin.seeder.ts` | With sign-in: the first admin through `@strutvane/auth`'s `createFirstAdmin()`. Seeding again keeps an existing admin (`first_admin_exists`); a password auth generates on a manual run is printed once |
| `Dockerfile`, `.dockerignore` | Only with `--deploy docker` (ADR-0021): multi-stage, non-root, no secrets, runs `node strut start` from the sources, `HEALTHCHECK` on `/up`, logs as JSON to stderr |
| `.devcontainer/` | Only with `--dev-container` (ADR-0021) |
| `docker/compose.yaml` | Docker mode only, git-ignored (ADR-0006): every port on 127.0.0.1 |

**Several projects on one computer (Docker mode).** Each new project gets its own Docker name (`COMPOSE_PROJECT_NAME` in `.env`: the name plus a random code, kept when you move the folder) and its own session cookie name, so same-named projects never share containers, data or a sign-in. Ports can move: when another program holds a port at `node strut services:up`, `npm run dev` or `npm start`, the project moves to the next free one, saves it in `.env` (`APP_PORT`, `APP_URL`, `FORWARD_*_PORT`) and prints the new address, so check the printed URL after a start. `node strut services:destroy` removes only this project's Docker data; `node strut services:rename` gives an older project with a plain name its own name, keeping its data.

`/up` is built in and answers `{"status":"ok"}`. The API is served under `/api`, like Laravel (the skeleton's `apiPrefix` in `bootstrap/app.ts`; `@strutvane/auth` answers under `/api/auth`). Tests use Vitest.

## Packages and the catalogue

Optional packages (question 22, plus the questions that bring a package, such as Redis, S3 storage, social login or SSO) come from the **package catalogue** (blueprint §3.3). The installer reads the hub's `catalogue.json` (format 2) through its own checker, which treats the file as untrusted, and offers only packages that are **published and compatible** with the framework being installed. A question whose packages are not released yet is not asked, and its flag is refused with the release it is planned for.

`--preview-catalogue` is a developer flag that offers the unreleased packages too, for trying them out.

A snapshot of the catalogue ships with the installer (`src/data/catalogue.json`), built by the hub's catalogue tool (`catalogue/` in the hub: `node src/cli/catalogue.ts build`) from the hub's `source.json` and live npm data. It is rebuilt for each release that moves the framework line or when add-ons are released. On 2026-12-29 (framework 0.5.9) it offers every add-on whose published `latest` accepts framework 0.5.8:

| Category | Add-ons on npm |
|---|---|
| Operations | [`backup`](https://www.npmjs.com/package/@strutvane/backup), [`health`](https://www.npmjs.com/package/@strutvane/health), [`inspector`](https://www.npmjs.com/package/@strutvane/inspector), [`log-viewer`](https://www.npmjs.com/package/@strutvane/log-viewer), [`observability`](https://www.npmjs.com/package/@strutvane/observability), [`queue-dashboard`](https://www.npmjs.com/package/@strutvane/queue-dashboard), [`redis`](https://www.npmjs.com/package/@strutvane/redis) |
| Data | [`api-explorer`](https://www.npmjs.com/package/@strutvane/api-explorer), [`charts`](https://www.npmjs.com/package/@strutvane/charts), [`dashboards`](https://www.npmjs.com/package/@strutvane/dashboards), [`import-export`](https://www.npmjs.com/package/@strutvane/import-export), [`search`](https://www.npmjs.com/package/@strutvane/search) |
| Back office | [`activity-log`](https://www.npmjs.com/package/@strutvane/activity-log), [`media-library`](https://www.npmjs.com/package/@strutvane/media-library), [`pdf`](https://www.npmjs.com/package/@strutvane/pdf), [`privacy`](https://www.npmjs.com/package/@strutvane/privacy), [`settings`](https://www.npmjs.com/package/@strutvane/settings) |
| Integrations | [`feature-flags`](https://www.npmjs.com/package/@strutvane/feature-flags), [`mail-templates`](https://www.npmjs.com/package/@strutvane/mail-templates), [`notification-channels`](https://www.npmjs.com/package/@strutvane/notification-channels), [`webhooks`](https://www.npmjs.com/package/@strutvane/webhooks) |
| Sign-in and identity | [`oauth-server`](https://www.npmjs.com/package/@strutvane/oauth-server), [`social-login`](https://www.npmjs.com/package/@strutvane/social-login) |
| Content | [`comments`](https://www.npmjs.com/package/@strutvane/comments), [`tags`](https://www.npmjs.com/package/@strutvane/tags) |
| Developer tools | [`agent-tools`](https://www.npmjs.com/package/@strutvane/agent-tools) |

Some of them also come with a question: AI assistants (on by default) adds `agent-tools`, activity history (on by default with teams) adds `activity-log`, "API access: OAuth 2.1 server" adds `oauth-server`, the Redis cache store adds `redis`, social login adds `social-login` and monitoring adds `observability` and `health`. The other names in the catalogue (form-builder, workflows, translations, resource-views, files, …) hold only a name placeholder on npm and are offered only with `--preview-catalogue`. Nothing is pre-selected in question 22. A description longer than one line of the picker is shortened for display (never a reason to hide a released package); a package whose manifest breaks a safety rule (control or invisible characters, look-alike letters) is still not offered.

Setup installs every picked add-on completely: before migrating it runs `node strut add <package> --yes` for each, the same command you would type (installers are idempotent, so `npm run setup` can run them again safely). Social login gets the providers you picked (`--providers`). In Docker mode, Redis and Search get their own `redis` / `meilisearch` containers, private to the compose network.

After the app exists, add a package with `node strut add <name>` (installs it and runs its installer), or `node strut install:<name>` for a package already in `package.json`.

## Migrating from v1

v1 (the `0.1.0` pre-release with presets) and v2 have nothing in common but the name: v2 is a new installer for the v2 app layout. Existing v1 projects keep working with the v1 packages; there is no automatic upgrade.

| v1 | v2 |
|---|---|
| A pre-release dist-tag, another package manager by default | `npm create strutvane@latest`, npm only |
| `--preset full\|api\|ui` | `--stack full\|api` (a UI-only preset is gone: the UI ships with the full app) |
| `--auth email,google` | `--sign-in email\|magic-link`, `--security`, `--social` |
| `--tenancy` | `--teams` (`--tenant switcher\|subdomain`) |
| `--docker=commit` | `--docker` (local stack, git-ignored), `--deploy docker` and `--dev-container` (committed, ADR-0021) |
| `--dry-run` | Gone: the review screen shows every answer before anything is written |
| `sv <command>` (`@strutvane/cli`) | `node strut <command>` (the framework's `strutvane` program) |
| Dependencies on `@strutvane/core`, `contracts`, `cli`, `devkit`, `logs` | Only `@strutvane/framework` and the chosen packages |
| `env.schema.ts` (Zod) | `config/*.ts` (`defineConfig`), validated by the framework at boot |
| `.strutvane/` git-ignored except `lock.json`, `base/`, `templates/` | `.strutvane/` committed except `.strutvane/local/` |
| Workspace-file guards | `.npmrc` guards (npm `>=11.19`) |

To move a v1 project, create a v2 app with the same answers and move your models, policies and routes across by hand.

## Programmatic API

```ts
import { EXIT, main } from 'create-strutvane'

const code = await main(environment) // see InstallerEnvironment: prompter, programs, folder, clock
if (code === EXIT.incomplete) console.log('run npm run setup')
```

## Development

```bash
npm ci
npm run ci          # lint, typecheck, tests with coverage (90/90/85/90), build
node src/cli.ts my-app --db sqlite --yes     # try it from source (Node strips the types)
```

The end-to-end suites run real npm, git and SQLite, and, when Docker is running, real MySQL 8.4, MariaDB 11 and PostgreSQL 18 containers with unique names that are removed afterwards. Because the Strutvane packages are not on npm yet, they use local stand-ins: `STRUT_LOCAL_PACKAGES=<folder>` makes the installer copy package folders (`strutvane-framework`, …) into the app instead of using the registry. It is also how the ecosystem's umbrella workspace tries an unreleased framework.

### The vendored skeleton

`skeleton/` is a committed copy of strutvane-skeleton at one pinned ref (`skeleton/vendor.json`: the commit and every file's git blob id). Never edit it by hand: the vendoring check test fails. To update it:

```bash
npm run vendor:skeleton -- --repo <skeleton clone> --ref <tag or commit>
STRUT_SKELETON_REPO=<skeleton clone> npm run ci   # also compares the record with git ls-tree
```

`.gitignore` and `.npmrc` files are stored as `_gitignore` / `_npmrc` (npm pack drops them) and renamed back when an app is written.

`STRUT_FRAMEWORK_TARBALL=<framework .tgz>` (from `npm pack` in a framework worktree) runs the opt-in integration test: a generated SQLite API app on the real framework, `node strut migrate`.

## Works alone, better together

| Package | Role |
|---------|------|
| [`@strutvane/framework`](https://github.com/vishwajit-vm/strutvane-framework) | The framework: MVC, ORM, migrations, CLI (`strutvane`), security, logging |
| [`@strutvane/auth`](https://github.com/vishwajit-vm/strutvane-auth) | Sign-in, tokens, 2FA, passkeys, teams |
| [`@strutvane/ui`](https://github.com/vishwajit-vm/strutvane-ui) | React admin UI built from your models |
| `@strutvane/design-strata` (the default), `@strutvane/design-crisp`, `@strutvane/design-vivid` | The looks of the UI: Strata, the official design, unless you pick another with `--design` |
| [`create-strutvane`](https://github.com/vishwajit-vm/create-strutvane) | This installer |

## Documentation

- **The flow:** [18 v2 blueprint §2.1–§2.2](https://github.com/vishwajit-vm/strutvane/blob/main/docs/18-v2-blueprint.md)
- **Release gates:** [19 production readiness](https://github.com/vishwajit-vm/strutvane/blob/main/docs/19-production-readiness.md)
- **Decisions:** [executive summary](https://github.com/vishwajit-vm/strutvane/blob/main/docs/00-executive-summary.md), [ADRs](https://github.com/vishwajit-vm/strutvane/tree/main/docs/adr)

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Every change ships with tests, docs and a changeset.

## Security

Please report vulnerabilities privately. See [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE) © 2026 The Strutvane Authors
