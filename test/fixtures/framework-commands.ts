/**
 * The commands a generated app really has, copied from their sources so the installer's tests can
 * check every command it prints or runs (test/printed-commands.test.ts).
 *
 * Why a copied list: the installer never depends on the framework (decision B8), and the real
 * packages are not installed in its tests. Refresh these lists when the framework or auth adds or
 * removes a command; the date and the source of each list are below.
 *
 * @module
 */

/**
 * `@strutvane/framework`: the output of `node strut help --json` (`data.commands[].name`) in an
 * app rendered from strutvane-skeleton, with the framework packed from branch `v2/app-runtime`
 * cd6f01e (version 0.2.0-next.2), run 2026-11-27. Re-checked 2026-12-01 against the PUBLISHED
 * framework 0.2.0-next.4 (the version `npm create strutvane@latest` installs today): the help
 * output of a freshly created app, minus the auth commands below, is exactly this list (minus
 * `list` and `help`). Re-checked 2026-12-05 against the PUBLISHED framework 0.3.0 (`node strut
 * help --json` in the skeleton's integration app): 0.3 adds the cache, mail, notifications, queue
 * and schedule commands below. Sources: framework `src/console/commands/**` (built-ins and app commands),
 * `src/console/commands/framework.ts` (database placeholders) and `src/commands.ts`
 * (`strutvane.commands`). `list` and `help` are answered by the runner itself
 * (`src/console/framework/run.ts`), so they are not in the help output. Re-checked 2026-12-13
 * against the PUBLISHED framework 0.5.1 (`node strut help --json` in the skeleton's integration
 * app): 0.5 adds `make:controller`; the `install:<name>` commands are below
 * ({@link PACKAGE_INSTALL_COMMANDS}).
 *
 * Not in the framework: `db:prepare`, `docker:prod`, `user:password`, `token:create`,
 * `install:teams`.
 */
export const FRAMEWORK_COMMANDS: readonly string[] = [
  'about',
  'add',
  'build',
  'cache:clear',
  'cache:forget',
  'cache:prune-stale',
  'cache:table',
  'config:cache',
  'config:clear',
  'db:backup',
  'db:pull',
  'db:restore',
  'db:seed',
  'db:shell',
  'db:studio',
  'db:wipe',
  'design:use',
  'dev',
  'doctor',
  'down',
  'env:check',
  'env:decrypt',
  'env:encrypt',
  'event:cache',
  'event:clear',
  'event:list',
  'help',
  'key:generate',
  'key:rotate',
  'list',
  'log:clear',
  'log:list',
  'log:tail',
  'mail:test',
  'make:command',
  'make:controller',
  'make:factory',
  'make:migration',
  'make:model',
  'make:observer',
  'make:policy',
  'make:resource',
  'make:rule',
  'make:seeder',
  'make:test',
  'migrate',
  'migrate:fresh',
  'migrate:refresh',
  'migrate:reset',
  'migrate:rollback',
  'migrate:squash',
  'migrate:status',
  'models',
  'notifications:prune',
  'notifications:table',
  'optimize',
  'optimize:clear',
  'permissions',
  'queue:clear',
  'queue:failed',
  'queue:flush',
  'queue:forget',
  'queue:prune-batches',
  'queue:prune-outbox',
  'queue:restart',
  'queue:retry',
  'queue:table',
  'queue:work',
  'registry:build',
  'registry:watch',
  'remove',
  'route:cache',
  'route:clear',
  'route:list',
  'routes',
  'schedule:clear-locks',
  'schedule:list',
  'schedule:run',
  'schedule:table',
  'schedule:test',
  'schedule:work',
  'security:check',
  'session:flush',
  'start',
  'storage:link',
  'sync',
  'up',
  'upgrade',
]

/**
 * `@strutvane/auth` commands (package.json `strutvane.commands`, `src/commands.ts`), present in
 * apps with sign-in. Read 2026-12-01 from the PUBLISHED auth 0.2.0-next.4
 * (`dist/commands.mjs`, the same list `node strut help --json` shows in a freshly created app),
 * plus one command that is not on npm yet (below).
 */
export const AUTH_COMMANDS: readonly string[] = [
  'auth:migration',
  'auth:user:create',
  // `node strut auth:user:password <email>`: sets a user's password (a hidden prompt on a
  // terminal, or `--password-env <VAR>`; never a flag). Added on auth branch
  // `feat/user-password-command`, to be first released in auth 0.2.0-next.5 (not on npm on
  // 2026-12-01). That is why the
  // installer's AUTH_RANGE is `^0.2.0-next.5` and the installer must not be released before it.
  'auth:user:password',
  // `node strut auth:token:create <email> --name <name> [--ability P]... [--expires-in-days N]
  // [--team <slug|id>]`, `auth:token:list <email>`, `auth:token:revoke <email> <id>`: personal
  // access tokens (acceptance B-16, B-19). Read 2026-12-20 from auth v0.5.3 `src/commands.ts`
  // (auth 0.5.4, `npm view @strutvane/auth dist-tags.latest` on 2026-12-20, has the same
  // commands), which AUTH_RANGE requires.
  'auth:token:create',
  'auth:token:list',
  'auth:token:revoke',
  // `node strut auth:kit <api|headless|basic|full>` (RFC-0030 §2): switches the kit's switches in
  // config/auth.ts. First released in auth 0.5.7 (auth#45; `dist/commands.mjs` of the PUBLISHED
  // 0.5.7, `npm view @strutvane/auth dist-tags.latest` on 2026-12-28). The marker comment in the
  // generated config/auth.ts names it, which is why AUTH_RANGE is `^0.5.7`.
  'auth:kit',
  // `node strut auth:recover [--list] [--email <e> --reset-password|--reset-2fa]` (RFC-0030 §5):
  // get back into an app from the server's terminal. Also first released in auth 0.5.7 (same
  // published `dist/commands.mjs`); nothing prints it yet.
  'auth:recover',
  'install:auth',
  'tenant:create',
  'tenant:member:add',
]

/**
 * Framework 0.5.0+: `node strut install:<name>` runs the installer of a package that is already in
 * the app's package.json and declares one (`strutvane.installer`), like `node strut add <name>`
 * without calling the package manager (framework CHANGELOG 0.5.0, e519ec9). The commands exist only
 * once the package is installed, so text that prints one must say so (the template README does).
 * `install:*` is the generic `install:<name>` placeholder; the named ones are the published
 * add-ons whose `latest` declares an installer and accepts framework 0.5 (`npm view
 * @strutvane/<name> strutvane.installer`, 2026-12-13): charts, dashboards, health, log-viewer,
 * redis, search, social-login. `install:auth` is auth's own command (above).
 */
export const PACKAGE_INSTALL_COMMANDS: readonly string[] = [
  'install:*',
  'install:charts',
  'install:dashboards',
  'install:health',
  'install:log-viewer',
  'install:redis',
  'install:search',
  'install:social-login',
]
