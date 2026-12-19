# {{APP_NAME}}

A [Strutvane](https://github.com/vishwajit-vm/strutvane) app: TypeScript, MVC, in the spirit of Laravel.

## The commands you need

```text
npm run dev                  start the app at APP_URL (port APP_PORT in .env)
node strut list              every project command (make:migration, migrate, db:seed, route:list, ...)
npm test                     run the tests (Vitest)
npm run typecheck            check the types (tsc)
npm run setup                after git clone, or to finish a setup that stopped
```

The address and ports come from `.env`, never from this file: `APP_URL` and `APP_PORT` for the app
(3000 unless setup found it taken). The summary at the end of setup prints the ones it chose.

`node strut <command>` is the project CLI (Laravel's `php artisan`). It works the same in PowerShell, cmd,
bash and zsh, with no `--` before flags.
<!-- @strut:if docker is true -->

With Docker, `node strut` runs each command inside the app container, `npm test` and
`npm run typecheck` included. A variable that a flag names (`--password-env ADMIN_PASSWORD`) is
copied from your terminal into the container, never the rest of your environment. The mail inbox
is on `FORWARD_MAILPIT_PORT` and a MySQL or PostgreSQL database on `FORWARD_DB_PORT` (both in
`.env`).

```text
node strut services:up       start the containers (npm run dev starts them too)
node strut services:status   what runs, and on which ports
node strut services:down     stop the containers (your data stays)
node strut services:destroy  remove this project's containers, volumes (its database) and network
node strut services:rename   give a project with a plain Docker name its own (its data is copied)
```

Several projects can run at once. Each has its own Docker name (`COMPOSE_PROJECT_NAME` in `.env`:
the folder name plus a random code, so two projects called `shop` never share containers). Keep
that name when you move the folder: your data is under it. `services:up` and `npm run dev` check
every port first: one another program took since the last start moves to a free port, saved in
`.env` and printed, so check the printed address. Starting `npm run dev` again stops only this
project's other dev server (the old terminal says so); the database and Mailpit keep running.
`services:destroy` lists exactly what it removes and asks first (`--yes` in scripts); it never
removes a volume the compose file marks external or names itself. `npm run setup` then starts
again with an empty database. Containers made in a folder that no longer exists (this project,
moved) are taken back by `services:up`; when the old folder cannot be checked (another drive, WSL
path, Docker on another machine), confirm once with `node strut services:up --adopt-moved`.
<!-- @strut:endif -->

## Adding a table

```text
node strut make:migration create_posts_table --seeder
  (edit database/migrations/..._create_posts_table.ts: add your columns)
node strut migrate
```

Columns live only in migrations. `migrate` applies them, then regenerates the types in `.strutvane/`
(committed, so a fresh clone type-checks), so `Post.query().where('title', ...)` is checked by the compiler.

## Adding a package

```text
node strut add redis         install @strutvane/redis and run its installer
node strut install:redis     run the installer of a package already in package.json
```

`node strut install:<name>` is for a package you installed yourself (`npm install
@strutvane/redis`, then `node strut install:redis`), like Laravel's `php artisan install:*`.
`node strut list` shows the `install:` commands of the packages in `package.json`.

## Where things are

| Path | What |
|---|---|
| `app/http/controllers/` | controllers (`post.controller.ts`) |
| `app/http/middleware/`, `app/http/requests/` | your middleware and form requests |
| `app/models/` | models (`post.ts`: `class Post extends Model('posts') {}`) |
| `app/policies/` | who may do what (`post.policy.ts`; deny by default) |
| `app/providers/` | service providers (`bootstrap/providers.ts` lists the ones that run) |
| `bootstrap/app.ts` | builds the app: config, providers, routes, middleware, error handling |
| `config/` | settings; values come from `.env` (`.env.example` lists every key the framework reads, never a secret) |
| `database/migrations/`, `seeders/`, `factories/` | schema, sample data, fake data for tests |
| `routes/web.ts`, `routes/api.ts` | routes (the API is served under `/api`, like Laravel; `GET /up` is the health check) |
<!-- @strut:if ui not none -->
| `resources/ui/` | the React UI (`main.tsx`) and your theme overrides (`theme.css`) |
<!-- @strut:endif -->
| `storage/` | logs (`storage/logs`), uploaded files (private in `storage/app/private`, public in `storage/app/public`), framework caches; never committed |
| `tests/` | `tests/feature` (boots the app) and `tests/unit` |
| `strut.js` | the `node strut` command |

## Settings and secrets

`.env` holds this computer's settings and secrets and is never committed. `APP_KEY` is the one root
secret: create it with `node strut key:generate`. Logging follows Laravel's channels: `LOG_CHANNEL`,
`LOG_STACK` and `LOG_LEVEL` in `.env`, files in `storage/logs`.

Every key the framework reads is already in `.env`; an empty value means the default, and a
database or service whose keys are empty is checked only when something uses it. For more
databases next to the default one (`DB_*`), name each in `config/database.ts` → `connections`
(for example `reports: { driver: 'pgsql' }`) and give it its own keys, `DB_REPORTS_*`
(`.env.example` shows the full list, commented out). Use one with `db.connection('reports')`, a
model's `connection: 'reports'` option, or `node strut migrate --database=reports`.
<!-- @strut:if ui not none -->

## Design

The UI uses the **{{DESIGN}}** design (`{{DESIGN_PACKAGE}}`, set in `config/ui.ts`). Your brand colour,
font and corner radius go in `resources/ui/theme.css`, which upgrades never touch. Switch design with
`node strut design:use <name>`.
<!-- @strut:endif -->

## Deploying

`npm run build`, then `npm start` (or `node strut start`) on the server, with `APP_ENV=production`,
`APP_DEBUG=false` and an https `APP_URL`. Health checks call `GET /up`. Run `node strut security:check`
before the first deploy.
