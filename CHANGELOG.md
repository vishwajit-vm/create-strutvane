# create-strutvane

## 0.6.2

### Patch Changes

- e2cfb0b: `--cache-store redis` now gives the app the Redis cache store and Redis sessions (#60). Setup still writes `CACHE_STORE=file` first, because the `redis` store only exists once `@strutvane/redis` is installed and setup boots the app before that. After the add-on's installer and the migrations ran, setup asks Redis through the app (`node strut cache:forget … --store=redis`, which deletes one unused key) and, when it answers, sets `CACHE_STORE=redis` and `SESSION_DRIVER=redis` in `.env` and `.env.example` (sessions only when `config/session.ts` accepts `redis`; only the installer's `file` values are replaced). When Redis does not answer, nothing changes and the "Ready" summary says what to start and the two keys to set. The default answer still writes `CACHE_STORE=database`; the queue stays on the database.

## 0.6.1

### Patch Changes

- 8eff806: The npm package now includes CHANGELOG.md, so the upgrade steps for each version can be read in `node_modules` and on npmjs.com (strutvane-tooling#25).

## 0.6.0

### Minor Changes

- bbf96bf: New apps start on framework 0.8 and the Strata design.
  
  - Generated apps depend on `@strutvane/framework` `^0.8.0`, `@strutvane/auth` `^0.5.11` and `@strutvane/ui` `^0.6.3`, the first auth and ui releases that accept framework 0.8. Setup checks the installed copies against the same floors.
  - Strata (`@strutvane/design-strata` `^0.5.4`), the official design, is the default: the design question lists it first and `--yes` picks it. `--design crisp` (`^0.5.3`) and `--design vivid` (`^0.6.1`) stay available.
  - The vendored skeleton is the framework 0.8 one: `.env.example` says `APP_URL` must be https in production and shows the `APP_REQUIRE_HTTPS=false` opt-out, lists `DB_SERVER_PUBLIC_KEY` / `DB_ALLOW_PUBLIC_KEY_RETRIEVAL` for MySQL 8 without TLS, and `config/filesystems.ts` explains 0.8's file modes and disk kinds.
  - The add-on catalogue is rebuilt from live npm (hub catalogue tool, 2027-01-02): question 22 and the questions that bring a package offer the 29 add-ons whose releases accept framework 0.8, now including form-builder, translations and workflows.

### Patch Changes

- ca46540: The cloud-storage add-on is now `@strutvane/storage` (it was `@strutvane/files`, never released). The catalogue entry is `storage` (`node strut add storage`), and the "File storage" question's cloud answer says what it covers: S3, R2, MinIO and Azure Blob. The `--storage s3` flag value is unchanged.

## 0.5.8

### Patch Changes

- b4c757e: The AI coding assistants question and the `agent-tools` catalogue entry no longer promise "skills": `@strutvane/agent-tools` 0.1 writes an `AGENTS.md` block and a local, read-only MCP server, and ships no skills.
- 55513e1: New MySQL apps install and migrate again (acceptance A-01, #39). `@strutvane/framework` 0.5.9 needs `mysql2 >=3.27.0` (a security advisory), but new apps pinned `mysql2 3.24.6`, so `npm install` stopped with ERESOLVE. The database drivers are now written as a caret range at the framework's peer floor (`mysql2 ^3.27.0`, `pg ^8.23.1`). In Docker mode the MySQL `db` service is reached with `DB_SSLMODE=require`: MySQL 8.4 serves its own TLS, and its `caching_sha2_password` sign-in needs TLS once mysql2 no longer fetches the server's key over plaintext (it failed with `PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED`). PostgreSQL in Docker keeps `disable`. The vendored skeleton also writes daily logs to `storage/logs/strutvane-<day>.log` instead of a `strutvane.log` folder (skeleton#26).
- 2455c64: Teams apps: `config/tenancy.ts` is written with bare keys (`enabled: true`, `column: 'tenant_id'`), the skeleton template's own form, instead of JSON (`"enabled": true`). Add-on installers read the file as text, and the ones released before framework 0.6 only recognised the bare form. With the JSON form, eight add-ons treated tenancy as off and wrote tables without the tenant column, which the ORM then refused at runtime (skeleton#29, framework#151). The file still loads as the same plain object.

## 0.5.7

### Patch Changes

- a40d3e3: Setup reads framework 0.5.8's own codes for a database that can't be reached (`database_unreachable`) and a refused login (`database_login_failed`) before the driver's words, so PostgreSQL `28000` and MySQL/MariaDB errno 1698 are now named as a refused login, and an unreachable server or an unopenable SQLite file is no longer shown as an unexplained failure. The messages name the `.env` keys the framework gave (`data.keys`), and a GRANT now says whose login it is for (`data.grantsFor`: the app's own login or the migrations' login). Older frameworks are still read as before (issue #28).

## 0.5.6

### Patch Changes

- c3a4984: Setup names more failures by their cause (issue #25). In Docker mode, when `docker compose exec` never reaches the app (a stopped or missing app container, an engine that does not answer, Compose refusing its input), setup now says so with the fix (`node strut services:up`, start Docker Desktop) instead of showing Docker's line as an unexplained failure. On MySQL and MariaDB, a migration the framework reports as `migration_interrupted` is named as a failed migration with the framework's hint. Captured MySQL 8.4 and MariaDB 11.8 outputs (server down, refused login, no rights, a refused migration) are now tested like the PostgreSQL ones.

## 0.5.5

### Patch Changes

- b3e9793: Acceptance fixes on the 0.5 line (2026-12-15 run), installer side:
  
  - A login that connects but lacks rights (PostgreSQL 42501, MySQL access denied) now shows the framework's own `database_permission_denied` report (framework 0.5.6+, exit code 5): its message, the GRANT statements from its hint one per line, the hint itself, a note that the test database needs the same rights, and the command that continues setup. The framework offers the app's runtime role only CONNECT (ADR-0007 rule 4), so the installer no longer proposes making that role the database owner when the framework has spoken; its own SQL stays as the fallback for older output (B-14).
  - `config/api.ts` mentions `VITE_API_URL` only in apps with a UI, and says how to make an API token (`node strut auth:token:create`, with `--team` in a teams app) when API tokens are on (B-18, B-16).
  - The "Ready" box has an "API token" line with `node strut auth:token:create <admin> --name "CI"` for apps with API tokens (B-16, B-19).
  - Every printed `cd` uses forward slashes and one shell word: a relative folder always starts with `./` (a name like `3d` stays a path in PowerShell), plain paths bare, anything else in single quotes (with "In PowerShell or Git Bash:" before the command, never after it), and no runnable `cd` at all for a folder name with a quote, control or bidi character (the folder is named in JSON, to open by hand), for every target form: a name, `.`, and `--resume` with a relative, nested or absolute folder; the "same error again" hint quotes a folder with spaces (B-23).
  - New apps depend on `@strutvane/framework` `^0.5.7` and `@strutvane/auth` `^0.5.4` (ui and the designs stay `^0.5.0`); setup moves an older installed framework or auth up to those versions. The generated `.env.example` and `.env` document `APP_REQUIRE_HTTPS` (commented out): when set, production refuses to start with an APP_URL that is not https (framework 0.5.7+; 0.6 makes that the default).
- Setup names a failed `node strut migrate --seed` / `migrate:status` by its cause, not its exit code. It reads the `--json` problem code first, then the shape of the human output. Exit code 3 is the framework's validation code (an invalid `.env`, a migration the replay refuses), so it now shows the framework's own message and hint instead of "The database could not be reached". An unreachable server and a refused login (both exit 1, an unexpected driver error) are named as such. A migration or seeder the database refused gets its own message and hint. Anything else is shown in the framework's words. The mapping is tested against output captured from framework 0.5.6 on PostgreSQL 17.
- Output from programs setup runs (the framework's CLI, database drivers) is printed as plain text: escape sequences, control and bidi characters are removed, and each failure line stays one line.
- The `--json` envelope is checked field by field (the last envelope-shaped block, a boolean `ok`, string error fields); the human output is read from the framework's own final report.
- The SQL shown for a missing database right comes from the framework's `data.grants` when present, else from its hint read quote-aware; when a statement does not end cleanly, only the hint is shown.
- The admin address in the printed `auth:token:create` and `auth:user:password` commands is re-checked from `.env`; anything but a plain address prints as `<email>`. An email address can no longer start with `-`.
- Only `GRANT … TO …` and `ALTER TABLE … OWNER TO …` statements from the framework are shown as SQL to run; anything else shows the hint alone.

## 0.5.4

### Patch Changes

- 8f07efc: Acceptance fixes from the 2026-12-15 run (no Docker, API-only, CI flags):
  
  - `--sign-in none` is refused with its plan (B-20): such an app could never be called, because nothing could create the API token it requires. Use `--stack api --sign-in email` meanwhile.
  - Your own server: a login that connects but has no rights (PostgreSQL `permission denied for database/schema`, MySQL `CREATE command denied`) gets the SQL that grants them, in the database and the migrate step, instead of "Unexpected error … report the bug" (B-14).
  - Without a terminal, failure hints say `npm run setup` instead of "choose Retry"; the PostgreSQL row-level-security warning is given only when `node strut security:check` finds the role bypasses it; the "same project" command follows the connection in `.env` (B-15).
  - A single-value flag given twice with different values is refused; unknown flags get "did you mean"; a bad project name is reported once, with a fixed name to use (B-21).
  - `npm create strutvane@latest .` creates the app in the current folder when it is empty or holds only `.git`; a failed write keeps what was there (B-22).
  - A teammate's `npm run setup` in a fresh clone works the same day an installer is released (B-23). The app's `.npmrc` holds new releases back a day and exempts Strutvane's own packages, but `npm exec` ignored that exemption for the installer it runs, so setup failed with "No matching version found for create-strutvane@… with a date before …" and needed `npm_config_min_release_age=0`. `strut.js` now fetches the exact recorded installer version with `npm pack` (which honours the exemption) and runs that tarball; its dependencies still follow the one-day rule (skeleton vendored at 6e60400, skeleton `main`).
  - The `cd` in the summaries is relative to where you are, and left out inside the project (for example a clone whose folder has another name).
  - Docker's "What's next" and "Ask Gordon" hints no longer appear in setup output or logs: everything the installer runs gets `DOCKER_CLI_HINTS=false`.

## 0.5.3

### Patch Changes

- 98bb044: Several Strutvane projects on one computer in Docker mode (issue #20):

  - a new project's Docker name (`COMPOSE_PROJECT_NAME` in `.env`) is its folder name plus a random six-digit code, written once, so two projects called `shop` never share containers, volumes or a network, not even a new one made where a moved project used to be; the session cookie name carries the same code, so projects on `localhost` never share a sign-in; existing projects keep the name in their `.env`; names must be lowercase letters, digits and `-`;
  - leftover Docker data under a new project's name is never deleted by default: setup reads each container's state and project folder, and data that a running container or another folder uses is never offered for removal (the project takes a new name instead); volumes alone are described as possibly belonging to a moved project; containers are never force-removed;
  - the generated app's `strut.js` (skeleton) checks every published port at `services:up`, `npm run dev` and `npm start`, moves a taken one to a free port (saved in `.env`, printed) and never shows Docker's raw "port is already allocated"; a second `npm run dev` of the same project replaces only the dev server (no container restarts) and the old terminal says so; when a command's container is stopped underneath it, a line says so; Docker's "What's next" hints are off;
  - setup records which folder the Docker name was generated for (`.strutvane/local/docker-name.json`, git-ignored); a copied folder (`cp -r`) is refused before it touches the original's data, and a moved one is confirmed once (a question in a terminal, or `--adopt-moved`), after which deletes from the new folder still need the name typed; a recorded folder this computer cannot check (a drive that is not connected) is never taken over without `--adopt-moved`; a record from another computer, or one committed to git, is refused as machine-local with the fix (`git rm --cached`);
  - containers under the same name from another folder are refused; a folder this computer cannot check (another system's path, a drive or share that is not connected, strut.js inside a container, Docker on another machine) is refused until `--adopt-moved`; a moved project's containers are never taken over without that confirmation;
  - new `node strut services:destroy [--yes]`: lists and removes exactly this project's containers, volumes and network, after asking; volumes the compose file marks external or names itself, and volumes of another project, are kept (`services:down --volumes` keeps the same ones); unless the name was generated for this folder, the name must be typed;
  - new `node strut services:rename [--yes]`: gives a project its own name, copying its data first (refused while it runs; only volumes it created are removed if a step fails); an invalid name in `.env` points here;
  - `.env` updates from `strut.js` are locked against a second run, keep a symlinked `.env` a link, and never leave a temporary copy behind;
  - the compose file mounts a named volume at every path its images declare (no anonymous volumes);
  - the Ready box tells Docker users how the log viewer (`LOG_VIEWER_TOKEN`) and the inspector (a gate) open;
  - the vendored skeleton also brings skeleton#16 (a half-migrated test database is rebuilt instead of failing every `npm test`).

## 0.5.2

### Patch Changes

- Fixes from the 2026-12-14 Docker-mode run in a folder that had held an earlier `my-app` (I-04, I-05, I-06):
  
  - **A new project never adopts an earlier project's Docker data (I-04).** Docker names volumes after the project (`my-app_node-modules`, `my-app_db-data`), and they outlive a deleted folder, so a new `my-app` mounted the old ones: npm said "up to date" over framework 0.5.1 and the old MySQL data kept passwords the new `.env` did not have. Before the containers first start for a new `.env` (a new project, a fresh clone, a restored `.env`), setup now lists the containers and volumes Docker holds under that name. In a terminal it shows exactly what it found and asks: remove it (the default), use a different project name, or stop. With `--yes`, in CI or without a terminal it deletes nothing: the project gets the next free name (`my-app-2`) in `.env` (`COMPOSE_PROJECT_NAME`, which `node strut` and setup pass to every `docker compose` call), and the output says what was found and the `docker volume rm …` command that deletes it. Projects that already claimed their name are never checked again.
  - **The installed Strutvane packages are checked after npm (I-04, I-06).** npm keeps any installed version that satisfies `^0.5.0`, and it had written `package-lock.json` from the old copy, so even a clean `npm ci` brought framework 0.5.1 back. Setup now compares the installed framework, auth, ui and designs with the releases this installer was built for (framework 0.5.4, auth 0.5.2, ui and designs 0.5.0) and updates any older one with `npm install <package>@^<minimum>`, which also rewrites `package.json` and the lockfile. The install line says what it updated (never "up to date" over an old copy); if a package is still too old, setup stops and names the Docker volume or folder to delete.
  - **`npm run setup` checks finished steps whose result can vanish (I-05).** A removed `node_modules` volume (or folder) is noticed and the dependencies are installed again, instead of trusting `setup.json` and failing in `auth:migration` with "Dependencies are not installed yet". A database with no migrations run (a removed database volume) gets its migrations, seeders and first admin again.

## 0.5.1

### Patch Changes

- Fixes from the 2026-12-13 acceptance runs (no-Docker and Docker mode):
  
  - **Picked add-ons are installed completely (N-06).** Setup now runs each add-on's installer itself (`node strut add <package> --yes`, the command you would type) before migrating, so its config, `.env` keys, migrations and provider are in place. The "Ready" box no longer prints a "Finish: node strut add …" line per add-on (nor repeats them on every `npm run setup`); it names the installed add-ons. Social login gets the providers you picked (`--providers`, D-12).
  - **inspector, observability and queue-dashboard are offered (N-07).** They are on npm for framework 0.5 but were marked unreleased. A catalogue description longer than one picker line is now shortened for display instead of hiding the package; safety checks still run on the full text.
  - **The admin one-time password is printed only to a terminal (N-09).** `node strut migrate:fresh --seed` (and `db:seed`) in a generated app no longer write it into logs or CI output; they print the `node strut auth:user:password` command instead.
  - **Retry explains itself.** The Retry choice says it runs the step unchanged; when a retried step fails exactly as before, setup says so plainly, points at the full log and `node strut doctor`, and no longer pre-selects Retry.
  - **Docker mode:** setup always brings the containers up before saying "Ready" (D-08); `node strut db:shell` works on PostgreSQL (D-09); picking Redis or Search adds private `redis` / `meilisearch` containers and points `.env` at them, and the Ready box says how to switch the cache to Redis (D-11).
  - An unknown `--features` id lists what can be picked (D-16); the "Setup is not finished" box explains npm's following "npm error code 2" block (D-21).
  - **The app template is re-vendored from strutvane-skeleton 9010c51 (skeleton#15).** In Docker mode `node strut` copies the variable a `--<word>-env NAME` flag names into the container (`node strut auth:user:password <email> --password-env ADMIN_PASSWORD` works; D-01); `npm run dev` / `npm start` stop a server left running in the container from a closed terminal instead of failing with "port in use" (D-04); `npm test` and `npm run typecheck` run through `node strut`, so in Docker mode they run in the container (D-05); `db:shell` on PostgreSQL logs in as the database owner on the dev database; the README takes its ports from `.env` (D-15).
  - **Docker mode: editing `.env` takes effect on the next start (D-06).** The app container no longer gets `.env` copied into its environment at creation (`env_file`), which shadowed later edits until the containers were recreated; the framework reads `/app/.env` itself. The installer's own Docker section of the README names `FORWARD_MAILPIT_PORT` instead of a fixed 8025 (D-15).
  - **Search starts no server it does not need.** The catalogue says search works on the database (no server) by default, or Meilisearch or Typesense. Docker mode adds the `meilisearch` container and `MEILISEARCH_HOST` only when the Meilisearch engine is picked, and setup hands a picked engine to search's installer (`--engine`); without a pick the add-on's own default applies (the database since @strutvane/search 0.1.1). Social login keeps getting the picked providers (`--providers`).
  - **Found by the 2026-12-14 acceptance run from the packed installer:** the generated `vitest.config.ts` gives `beforeAll` hooks two minutes (`hookTimeout: 120_000`), because the first `npm test` migrates the whole MySQL test database there and took about 20 s in Docker, past Vitest's 10 s default, leaving a half-applied migration; Docker-mode setup checks that every published port really is published (`docker compose port`) and recreates a container that Docker started without its port (left "Created" by an earlier start that failed on a taken port), instead of saying Ready; the containers line names every container it started (`redis`, `meilisearch` too).

## 0.5.0

### Minor Changes

- New apps are on the 0.5 core train: `@strutvane/framework` `^0.5.0`, with `@strutvane/auth`, `@strutvane/ui` and the chosen design `^0.5.0` too.
  
  - The app template is re-vendored from strutvane-skeleton's 0.5 branch: `.env.example` lists framework 0.5's query-cancel keys (`DB_STATEMENT_TIMEOUT_MS`, `DB_QUERY_CANCEL`, `DB_MAX_CANCELS`) and, marked "framework 0.5.1+", `DB_CLIENT_CHECK_INTERVAL_MS` and `DB_RELEASE_CEILING_MS`; `bootstrap/app.ts` shows how to trust a front end on another origin (`validateCsrfTokens({ origins })`) now that framework 0.5 checks the `Origin` of signed-in writes; the README documents `node strut install:<name>`; the generated types carry each column's kind (aggregates).
  - The package catalogue snapshot is rebuilt from npm (2026-12-13): question 22 and the questions that bring a package now offer the add-ons published for framework 0.5 (charts, dashboards, health, import-export, log-viewer, redis, search, social-login).
  - Question 22 pre-selects nothing. It used to pre-select the log viewer, which no catalogue offered until now; a new app gets the same packages as with 0.4 unless you pick more.

## 0.4.1

### Patch Changes

- 993e59e: The "Database name" question no longer says the database is created when it's missing. On your own database server the installer never creates it: setup checks the connection and, when the database doesn't exist yet, stops and prints the exact SQL for an administrator to run once. The prompt and its `--help` line now say so.
  
  The vendored skeleton is updated to strutvane-skeleton eae5e15: comments now name `node strut add <name>` (the command that exists), and `theme.css` describes `--density` as a number (1 = the design's normal size), as the designs read it.
- 053bb91: `--admin-password generate` now says what really happens (acceptance H-07, #13): the generated password is shown once, at the end, only in an interactive run; with `--yes`, in CI or without a terminal it is never printed (logs are kept), and the Ready box says so and gives `node strut auth:user:password <email>`. The help line, the question and the README say the same.
  
  The bundled package catalogue is rebuilt from the hub's catalogue tool and live npm data for framework 0.4 (#14). It now offers the add-ons whose published `latest` accepts framework 0.4: `@strutvane/health` 0.2.0, `@strutvane/redis` 0.2.0 and `@strutvane/social-login` 0.3.0 (so the social login, cache store and package questions are asked again; picking one adds the dependency, and the "Ready" box gives a `Finish: node strut add <package>` line for each, the step that runs its installer). The old snapshot was the spike 21 seed, where no package was published.

## 0.4.0

### Minor Changes

- 7efd9b5: New apps are created on the 0.4 core train: `@strutvane/framework`, `@strutvane/auth`, `@strutvane/ui` and the chosen design (`@strutvane/design-crisp` or `@strutvane/design-vivid`) are all `^0.4.0` in the generated `package.json`, and catalogue packages are checked against framework 0.4.0.
  
  Framework 0.4 takes the relations an app can include (`?include=`) from the model's own methods, written into `.strutvane/resources.json` by `node strut migrate`. The installer already runs `migrate` during setup, so a new app has that file from the start.
  
  Existing apps are not changed. To move an app from 0.3 to 0.4, put the five packages above on `^0.4.0` together, run `npm install`, then `node strut migrate`.

## 0.3.1

### Patch Changes

- 4659ae1: Fixes from the 0.3 acceptance run:
  
  - `--help` shows the `--features` default the installer really installs (`[none]` while the catalogue offers none of the default features), not `[log-viewer]` (G-10).
  - `CACHE_STORE` and `QUEUE_CONNECTION` follow the cache answer that `strutvane.json` records: the default `database` answer uses the framework's database cache store and queue, and setup writes their table migrations (`node strut cache:table`, `node strut queue:table`; skipped when already there) (G-07).
  - `config/auth.ts` writes `passwords.rejectCommon: true`: new apps refuse common passwords (decision #142).
  - The vendored skeleton is updated: `/` is the UI in apps with a UI (sign-in, then the admin's home page), a complete 0.3 `.env.example` (mail, queue, server limits), and `npm test` migrates the test database first.

## 0.3.0

### Minor Changes

- New apps get the 0.3 core train: `@strutvane/framework`, `@strutvane/auth`, `@strutvane/ui` and the designs at `^0.3.0` (plain 0.x versions from now on, no more `-next.N`). The rendered skeleton registers every config file in `config/index.ts` (so `config/auth.ts`, `config/tenancy.ts` and `config/ui.ts` take effect), binds auth's mail (`app/providers/auth-mail.provider.ts`: your mail transport, `storage/logs/mail.log` in local development, a setup error elsewhere) and shares the `users` table across teams, so `--teams` apps seed. A new opt-in suite (`test/auth-features.e2e.test.ts`) checks on the real packages that two-factor and verification routes answer 401, not 404, and that an unconfirmed account cannot sign in.

### Patch Changes

- 32e6a0b: New apps serve their API under `/api`, exactly like Laravel (decision of 2026-12-02; it replaces the `/api/v1` of 2026-11-30). The vendored skeleton says `apiPrefix: '/api'`, and the installer's own files follow it: `config/api.ts` (`prefix: '/api'`, the public route `/api/health`), `AGENTS.md` and the README. `config/api.ts` also says `version: ''`, so `@strutvane/auth` (every release from 0.2.0-next.3) answers at `/api/auth`, where the UI calls it, and never adds `/v1` on its own.

## 0.2.0-next.6

### Patch Changes

- Every command the installer prints works as printed. Pre-releases printed `npm create strutvane@next …` and `npx create-strutvane@next …` (the `--help` usage, the "same project without questions" line, the missing-name and swallowed-flags messages), but since decision #131 every pre-1.0 release is published to `latest` and npm has no `next` tag any more, so those commands failed: they now say `@latest`, for pre-releases and releases alike. The "Ready" summary, the no-terminal warning and the generated README told people to set the admin's password with `node strut user:password <email>`, a command no package has: they now name `node strut auth:user:password <email>` (it asks for the password without echoing it, or reads the variable named by `--password-env`; a password is never a flag), which ships in `@strutvane/auth` 0.2.0-next.5, so new apps need that auth or later. Two other commands that never existed are gone: `node strut token:create` (no-sign-in apps: the summary, README and `config/api.ts` now say no command creates an API token yet) and `node strut install:teams` (`config/tenancy.ts` now says what turning teams on takes).

## 0.2.0-next.5

### Patch Changes

- The API of a new app is served under `/api/v1` everywhere, as the skeleton's `bootstrap/app.ts` (`apiPrefix`), `@strutvane/auth` (`/api/v1/auth`) and the UI (`VITE_API_URL`) already say: `config/api.ts` (`prefix`, the public health route `/api/v1/health`), `AGENTS.md` and the README. The installer reads the prefix from the vendored skeleton instead of writing its own, so the two can't disagree again. Apps now need `@strutvane/auth` 0.2.0-next.3 or later (the first that answers under `/api/v1/auth`; with 0.2.0-next.2 the UI's sign-in calls would get 404s).
- Generated apps install new Strutvane releases at once. Their `.npmrc` keeps third-party versions waiting a day (`min-release-age=1`) but only exempted `@strutvane/*`, so `strutvane` and `create-strutvane` (no scope) were held back a day after every release; both are now exempt by exact name. `prefer-online=true` makes every install re-check the registry instead of trusting cached package metadata, so `npm i <package>` gets the version that is `latest` right now.
- New apps come from strutvane-skeleton `ad1fe26` (its integrated 0.2 template), pinned to the full commit. What that brings: the role map in `config/auth.ts` states every role's scope; `.env.example` lists every framework key with a comment and a commented extra-connection example; the sample-user seeder can run again (fixed emails, an existing user is skipped, so `node strut db:seed` twice no longer stops at the unique email); `bootstrap/providers.ts` registers `@strutvane/auth/provider` in apps with sign-in; `.gitattributes` keeps line endings stable; `storage/app/private`; and an `.npmrc` that lets `strutvane` and `create-strutvane` install the moment they are released and re-checks the registry on every install (`prefer-online=true`).

## 0.2.0-next.4

### Patch Changes

- de58891: Generated `.env` and `.env.example` list every key the framework reads (decision #132), in every setup: all default-connection `DB_*` keys including the owner role for migrations (`DB_MIGRATION_URL`, `DB_MIGRATION_USERNAME`, `DB_MIGRATION_PASSWORD`), `DB_MIGRATION_REPLAY_TIMEOUT` and the production opt-outs `DB_UNSAFE_NO_TLS` / `DB_UNSAFE_PRIVILEGED_ROLE` (empty), `TRUST_PROXY=0`, and the `REDIS_*` keys (used once `@strutvane/redis` is installed). Values work without a server; secrets stay empty in `.env.example` and are generated into `.env` only. Docker-mode PostgreSQL runs migrations as the owner role its init script creates and the app as the plain role; Docker MySQL and your own server leave the owner-role keys empty, with a comment. Switching to SQLite keeps the database keys listed instead of commenting them out.
- de58891: "Your own database server" setups work with the real framework: setup checked the server with `node strut db:prepare`, a command the framework does not have, so that install path always failed. It now checks the login and the database with the framework's `node strut migrate:status --json`. Setup no longer creates databases or PostgreSQL roles (the framework has no command for it): a missing database, or a login without rights on it, stops setup (fail closed, Retry / Skip / Stop) with the exact SQL an administrator runs once for the app's and the test database, and a refused login offers "Change the connection details". The login you typed stays in `.env`. Generated READMEs, deploy notes and Dockerfiles no longer mention `node strut docker:prod` (it never existed); the files are yours to edit.

## 0.2.0-next.3

### Patch Changes

- 0b511d5: Generated apps work on macOS with scripts switched on: their package.json `allowScripts` now refuses `fsevents`' install script (`"fsevents": false`). Vite and Vitest pull in fsevents on macOS, and under the app's `strict-allow-scripts` every rebuild with scripts on (the installer's `npm rebuild` of approved packages, or a developer's) failed with ESTRICTALLOWSCRIPTS. The refusal is name-only, as `npm deny-scripts` writes it, so it keeps covering fsevents when Vite moves to a newer version; fsevents ships its binary prebuilt, so nothing is lost.
- f261703: Generated apps get a role map in `config/auth.ts` that matches `@strutvane/auth` 0.2.0-next.2: every role states its `scope`, `admin` stays a platform role (`scope: 'global'`), and with teams on the team creator's reserved `owner` role and the other starting roles are team roles (`scope: 'tenant'`). Without teams every starting role is a platform role and there is no `owner`. The map also lists the records no wildcard may reach (`wildcardExclude`, hub docs/07 §4.4), `newModelDefaults` and an empty `defaultRoles`. Generated apps now depend on `@strutvane/auth` `^0.2.0-next.2`; `config/permissions.ts` only records the starting-roles answer and points to the role map.

## 0.2.0-next.2

### Patch Changes

- 548044a: Apps with sign-in now use `@strutvane/auth` 0.2.0-next.1 (the minimum the installer asks for) for the first admin. Setup runs `node strut auth:migration` before `node strut migrate --seed`, so auth's migrations are the app's own files (committed with the first commit) and its tables exist before seeding. The generated `admin.seeder.ts` imports `createFirstAdmin` and `FirstAdminError` from `@strutvane/auth` directly: seeding again skips an existing first admin (`first_admin_exists`), every other refusal fails the seed with auth's message, setup's one-time password is passed to auth from the environment, and a password auth generates on a manual run is printed once (it is stored nowhere else).
- 7dfd467: Setup no longer crashes when a program exits before reading its input: on Linux, `npm run setup` could die with `write EPIPE` at the git step (`git --version` exits at once). Programs that get no input now start with an empty stdin, and a failed write is logged, not fatal. Docker in "Windows containers" mode (Docker Desktop switched to Windows containers, or Windows Server) is no longer treated as usable: Docker mode is not offered as the default there, and an explicit `--docker` stops with exit 2 and how to switch to Linux containers, instead of failing at `compose up` with "no matching manifest".

## 0.2.0-next.1

### Minor Changes

- e064d13: New apps are rendered from strutvane-skeleton (the app template, like laravel/laravel), vendored at a pinned commit and checked file by file, instead of inline templates. This fixes seven ways the generated app disagreed with framework 0.2: imports from `@strutvane/framework/database` and `/schema`, typed `defineConfig` config files listed in `config/index.ts`, `defineRoutes` with invokable controllers, `npm start` as `node strut start` (the Dockerfile too), factories with a numeric `sequence`, seeders reading `APP_ENV` from `SeedContext.env`, and `CACHE_STORE=file` (there is no database cache store). `.env.example` now comes from the skeleton (production-safe, every key, no secrets, Laravel-style `LOG_*` channels); `.env` gets the local values. `config/cors.ts` and `CORS_ORIGINS` are gone (CORS is off by default). The first-admin seeder calls `@strutvane/auth`'s planned `createFirstAdmin()` and says how to finish when the installed auth does not have it yet. Apps with a UI get a `vitest.config.ts`, so `npm test` finds the tests.

### Patch Changes

- Docker-mode apps now reach their database: the generated `.env` sets `DB_SSLMODE=disable` for the `db` container, which serves no TLS on the private compose network (before, `migrate` failed in every new Docker-mode app). The opt-in production image now starts the framework's `strutvane` command directly as PID 1, so `docker stop` shuts the app down gracefully instead of killing it after the grace period.

## 0.2.0-next.0

### Minor Changes

- b2cdbcc: create-strutvane v2: the real `npm create strutvane` installer (hub blueprint 18 §2.1; `@next` until 1.0), ported from the audited spike 13.
  
  - **Laravel's flow on npm:** Recommended or Custom questions (every one has a flag), a review screen, then files, secrets, ports, database, install, migrate and seed, git, and `npm run dev`. Progress is saved after every step; `npm run setup` continues from the first unfinished one, and also sets up a fresh clone from the committed `strutvane.json`. Exit codes: 0 ready, 1 nothing created, 2 setup unfinished, 130 cancelled.
  - **Any database, with or without Docker:** your own MySQL, MariaDB or PostgreSQL (XAMPP, WAMP, MAMP, Laragon, Postgres.app, remote), Docker mode like Laravel Sail, or SQLite. Plain-language connection errors, database creation, and PostgreSQL owner and app roles so row-level security applies.
  - **Generated apps depend on `@strutvane/framework` `^0.2.0-next.0`** and only the packages their answers bring, never `@strutvane/core`, `contracts`, `cli`, `devkit` or `logs`. They get `engines.node >=24.3` and an `.npmrc` with npm's supply-chain guards (`ignore-scripts`, `strict-allow-scripts`, `min-release-age`, `allow-git=none`).
  - **Packages from the catalogue:** question 22 and the questions that bring a package read the hub's format-2 `catalogue.json` (a snapshot ships with the installer) and offer only published, compatible packages; unreleased ones are hidden and their flags refused with their plan. `--preview-catalogue` offers them for testing.
  - **The app layout of the v2 decisions:** dot-suffix file names (`user.policy.ts`, `database.seeder.ts` with `strut:seeders` markers), Vitest tests, `DB_CONNECTION=pgsql`, sign-in features in `config/auth.ts` (no `AUTH_*` keys), role presets `admin-member` / `admin-manager-member-viewer`, `node strut list`, the API under `/api`, a built-in `/up` that answers JSON, the `migrations` table, SQLite at `database/database.sqlite`, and `CORS_ORIGINS` checked with errors that name the key.
  - **Opt-in container files (ADR-0021):** a production `Dockerfile` (non-root, no secrets, `HEALTHCHECK /up`, JSON logs to stderr) and a dev container.
  
  **Migrating from v1:** v1's presets, pnpm support, `--dry-run`, `sv` and `env.schema.ts` are gone, and there is no automatic upgrade of a v1 project. Create a v2 app with the same answers (the README maps every v1 flag) and move your models, policies and routes across.

## 0.1.0-next.0

### Minor Changes

- First implementation of the Strutvane project starter (Phase 1):
  
  - `npm create strutvane@latest` with three presets (`full`, `api`, `ui`), five databases (PostgreSQL, MySQL, SQLite, Azure PostgreSQL/MySQL with passwordless Entra ID), five sign-in methods, multi-tenancy and extras (queue, cache, mail, audit, OpenTelemetry, logs).
  - Every question has a flag; `--yes` and non-terminal runs never prompt; `--dry-run` shows the file tree and a full diff and writes nothing. Cancelling at any question creates nothing (exit code 130).
  - npm-safe and Windows-safe project names; a non-empty folder is never touched.
  - Files are written through `@strutvane/devkit`'s staged, transactional file system: a failure halfway rolls every file back and removes the folder.
  - `.env` gets generated secrets (the first admin password is shown once); `.env.example` is written by devkit's env editor and never contains a secret. `env.schema.ts` validates the same keys with Zod.
  - Local services in `docker/compose.yaml`, git-ignored by default (ADR-0006); `--docker=commit` to share it. Credentials come from `.env`, ports bind to 127.0.0.1.
  - Generated projects depend on the project-local `@strutvane/cli` (the `strutvane` launcher runs it), and the starter API route is explicitly `public: true` (custom routes need a signed-in user otherwise).
  - Generated projects pass their own `lint`, `typecheck` and `test` from the first minute and include a README, a CLAUDE.md and a GitHub Actions workflow with SHA-pinned actions.
