# CLAUDE.md: create-strutvane (`create-strutvane`)

Project memory for Claude Code in this repository. Keep this file short, accurate and current.

## Ecosystem memory (shared by every Strutvane repo)

The file below is synced from strutvane-tooling and is identical in every repo. It covers how the whole ecosystem fits together: repo map, decisions, connection rules, standards, workflow and current status. Read it before changing anything.

@.claude/ECOSYSTEM.md

## What this repo is

The v2 installer: `npm create strutvane@latest my-app` (hub blueprint `docs/18-v2-blueprint.md` §2.1–§2.2, Laravel's flow on npm). Questions (or flags) → review → files → secrets → ports → database → install → migrate + seed → git → `npm run dev`. It is the hub's spike 13 ported to production, with the consistency decisions of `spikes/CONSISTENCY-2026-11-15.md` applied.

## Status

- **v2, plain 0.x since 0.3.0 (decision #137), lockstep with the core train (decision #128).** Changesets left pre mode; never `changeset pre enter` again. Printed commands use `DIST_TAG` (`@latest`: since decision #131 every pre-1.0 release goes to `latest`, and npm has no `next` tag since 2026-12-01). The release gates are hub `docs/19-production-readiness.md` (R1–R9); evidence goes in `RELEASE-READINESS.md`.
- Generated apps depend on `@strutvane/framework` `^0.5.9`, `@strutvane/auth` `^0.5.7` and `@strutvane/ui` `^0.5.2` (each the newest on npm, checked 2026-12-29; never name an unpublished version), the three designs (Strata, the default since 2026-12-21 (ADR-0024), then Crisp and Vivid; `DESIGNS` and `DEFAULT_DESIGN` in `options.ts`, `DESIGN_PACKAGES` in `version.ts`) `^0.5.0` (`DESIGN_RANGE`) (`CORE_RANGES` in `version.ts`, one range per core-train package; `MINIMUM_VERSIONS` equals each floor and is never below a version the catalogue snapshot lists for the same line, `test/install-versions.test.ts`, so a snapshot rebuild moves the floors too). The catalogue snapshot was rebuilt on 2026-12-29 from the hub tool (hub branch `catalogue/1229-strata`, on top of `catalogue/1229-released-addons`; it adds Strata and framework 0.5.9): 26 add-ons offered; `test/fixtures/npm-released.ts` pins them. With agent-tools released, "AI assistants" (default on) adds `@strutvane/agent-tools`, so end-to-end runs on the stand-ins pass `--no-agents`. The vendored `skeleton/` carries `^0.5.0`; the installer writes `CORE_RANGES` over it either way (`templates/project.ts`). A login without rights: framework 0.5.6+ exits 5 with `database_permission_denied` and the GRANT in its hint; setup shows that hint (`frameworkDenial`, `frameworkPermissionFailure`) and falls back to its own SQL only for older output. A failed `node strut` command is named by its cause (`steps/command-failure.ts`: the `--json` code first, then the human shape), never by the exit number: in the framework 3 is validation, and an unreachable server or wrong password exit 1 (real outputs in `test/fixtures/framework-output.ts` for PostgreSQL, `framework-output-mysql.ts` for MySQL/MariaDB; in Docker mode Docker's own `docker compose exec` failures, `docker-exec-output.ts`, are named first when the output has no framework report, issue #25). Question 22 pre-selects nothing (`DEFAULTS.features` is `[]`, 2026-12-13). `test/auth-features.e2e.test.ts` installs the REAL framework and auth (opt-in: `STRUT_AUTH_TARBALL` or `STRUT_E2E_REGISTRY=1`); the end-to-end tests still use local stand-ins (`STRUT_LOCAL_PACKAGES`, `test/fixtures/packages`) so they stay fast and independent of the registry. Keep the stand-ins in step with the shapes the vendored skeleton uses (for example `Model.query().where().exists()`, `@strutvane/auth/provider`, `withRouting({ apiPrefix })`, `app.container.singleton`, `MailManagerToken`, `AuthMailerToken`, `@strutvane/framework/core` `LoggerToken`).
- The API prefix (`/api`, like Laravel; decision 2026-12-02) is the skeleton's (`bootstrap/app.ts` `apiPrefix`); `skeletonApiPrefix()` reads it, and `config/api.ts` (with `version: ''`, so auth never adds `/v1`) and `AGENTS.md` follow it.
- npm only (`npm ci`, `npm run ci`); no pnpm.

## Code map (`src/`, one concept per file)

| File | Role |
|---|---|
| `question-registry.ts` | ONE array of every question (id, group, flag, default, `when`, packages, ★). Engine, flags, help, review, resume, package list and availability all loop over it |
| `options.ts` | Defaults and the rules about which answers go together → frozen `ProjectOptions` |
| `catalogue.ts` (+ `catalogue/`) | Internal adapter for the hub's format-2 `catalogue.json` (untrusted input), "published and compatible", `--preview-catalogue`, follow-up questions. The snapshot `src/data/catalogue.json` is built by the hub catalogue tool from live npm data: rebuild it whenever the framework line moves (#14). Engine tests use the spike 21 seed (`test/fixtures/catalogue-preview.json`, mocked in) |
| `add-ons.ts` | The picked catalogue add-ons and the `node strut add <package> --yes` runs the migrate step makes for them (N-06; social login gets `--providers`). The Ready box names them; it never prints "Finish" lines |
| `version.ts` | Every version written into apps: framework range, core train, absorbed packages (never generated), drivers, Vitest |
| `questions.ts` | Asks what is missing (visible questions only), review screen, "Change an answer" |
| `args.ts`, `swallowed-flags.ts` | Flags (from the registry), and npm's swallowed-flag detection |
| `main.ts`, `cli.ts` | The flow, `--resume` (also a fresh clone from `strutvane.json`); `cli.ts` only wires the process |
| `setup-state.ts` | `.strutvane/local/setup.json`, or `strutvane.json` for a fresh clone |
| `steps/*` | files, secrets, ports, database (Docker or your own server), install, migrate, git; recovery choices. Your own server is only checked (`node strut migrate:status --json`, `own-server-check.ts`): the framework creates no databases, so a missing one stops setup with the exact SQL |
| `skeleton/app.ts`, `skeleton/vendor-record.ts` | The app is rendered from the vendored strutvane-skeleton (`skeleton/` at the repo root, pinned in `skeleton/vendor.json`, refreshed only by `npm run vendor:skeleton`) with the skeleton's own `renderSkeleton`/`resolveAnswers` |
| `templates/*` | What the installer adds on top (pure functions): `project.ts` (assembly, deps), `app-files.ts` (answer-only configs, `config/auth.ts`/`tenancy.ts` generators, admin seeder), `auth-roles.ts` (the role map in `config/auth.ts`: explicit scopes, `admin` platform-only, team roles and `owner` `scope: 'tenant'` with teams), `env.ts` (merge onto the skeleton's `.env.example`), `compose.ts`, `workflow-files.ts` |

## Key behaviours to keep (tests enforce them)

- Generated apps never name `@strutvane/core`, `contracts`, `cli`, `devkit` or `logs` (property test + a fail-closed guard in `templates/project.ts`).
- A question that brings a package is visible only when the package is published and compatible; its flag is refused with the plan otherwise (decisions #3, #109). The core train is always available.
- Secrets never reach a flag, `strutvane.json`, `setup.json`, `.env.example`, the review or the log.
- File names: models plain, everything else dot-suffixed (`user.policy.ts`, `database.seeder.ts` with `strut:seeders` markers). Vitest tests. `DB_CONNECTION=pgsql`. `/up` JSON. `migrations` table. SQLite at `database/database.sqlite`.
- The end-to-end suites use throw-away, uniquely named containers and remove them; never touch other stacks. docker.e2e labels everything it starts (`strutvane.test=create-strutvane`, `strutvane.test-run`, `strutvane.test-folder`; the installer's own compose calls through the test-only preload `test/helpers/compose-label-hook.ts`) and removes it in `afterAll`, on signals/exit and in the global teardown; `test/global-setup.ts` sweeps earlier runs' labelled leftovers only when their folder is gone and they are older than 6 hours (issue #26). Never remove anything without the label.
- Setup installs picked add-ons completely (installers before `auth:migration`/`migrate`). Docker mode re-runs the database step on every setup (`everyRun`, D-08) and adds private `redis`/`meilisearch` services when those add-ons are picked (D-11). A retried step that fails identically is said plainly with the log and `node strut doctor` (`runner.ts`).
- Several projects on one computer (issue #20): a new project's `COMPOSE_PROJECT_NAME` is `uniqueComposeName` (folder name + 6 hex of the SHA-256 of its absolute path, lower-cased on Windows; `names.ts`), the same rule the vendored `strut.js` uses for its suggestion; existing `.env` names are kept. The runtime half (port re-checks at `services:up`/`dev`/`start`, the Docker-name guard, `services:destroy`, no Docker hints, a second dev replaces only the server) lives in the skeleton's `strut.js`. The compose file mounts a named volume at every `VOLUME` its images declare (`IMAGE_VOLUMES`, re-check when `IMAGES` changes). In Docker mode the Ready box says how the log viewer (`LOG_VIEWER_TOKEN`) and the inspector (a gate) open.
- Docker mode never adopts another project's data (I-04): every NEW `.env` (create, fresh clone, restored `.env`) writes the marker `.strutvane/local/docker-name-unclaimed`; the database step then checks Docker for containers/volumes under `COMPOSE_PROJECT_NAME` before the first `up` (`steps/docker-leftovers.ts`): ask remove/rename/stop in a terminal, else rename to `<name>-2` in `.env` and never delete. After npm, the core train is checked against `MINIMUM_VERSIONS` (`version.ts`, raise them every release) and moved up with `npm install <pkg>@^<min>` (`steps/installed-versions.ts`, I-04/I-06). A `done` step with `stillDone` (install, migrate) is re-checked on every resumed run (I-05).
- A fresh clone's `npm run setup` runs the vendored `strut.js` `setup()`: `npm pack create-strutvane@<recorded version>` then `npm exec` of that tarball, because `npm exec` age-checks a registry name without `min-release-age-exclude` (npm 11.19; acceptance B-23). Everything the installer spawns gets `DOCKER_CLI_HINTS=false` (`spawn.ts` `CHILD_ENV`).
- Every `node strut <command>` the installer prints, writes or runs exists in the framework, `@strutvane/auth` or `strut.js` (`test/printed-commands.test.ts`, lists in `test/fixtures/framework-commands.ts`). It scans `src/` literals AND the rendered apps plus the "Ready" summary; there is no allow-list for the installer's own text, and a command built at runtime fails. Only verbatim skeleton text has a pinned, shrink-only list (`SKELETON_GAPS`). Every printed `npm create strutvane@<tag>` names a tag in `test/fixtures/npm-dist-tags.ts`.

## Commands

- `npm run ci`: lint → typecheck → tests + coverage (90/90/85/90) → build
- `node src/cli.ts my-app --db sqlite --yes`: try it from source

## Conventions

- TypeScript strict, ESM only, Node 24.3+. No `any`, no non-null assertions.
- Runtime dependencies: `@clack/prompts` only (decision B8: no framework dependency; the installer runs before any app exists and must stay small).
- Windows, macOS and Linux are first-class: programs run without a shell (`node npm-cli.js`), PATH lookups use absolute entries only.
