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
 * cd6f01e (version 0.2.0-next.2), run 2026-11-27. Sources: framework `src/console/commands/**`
 * (built-ins and app commands), `src/console/commands/framework.ts` (database placeholders) and
 * `src/commands.ts` (`strutvane.commands`). `list` and `help` are answered by the runner itself
 * (`src/console/framework/run.ts`), so they are not in the help output.
 *
 * Not in the framework (checked with a grep of `src/` at cd6f01e): `db:prepare`, `docker:prod`,
 * `install:<name>`, `user:password`, `token:create`.
 */
export const FRAMEWORK_COMMANDS: readonly string[] = [
  'about',
  'add',
  'build',
  'cache:clear',
  'cache:forget',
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
  'key:generate',
  'key:rotate',
  'log:clear',
  'log:list',
  'log:tail',
  'make:command',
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
  'optimize',
  'optimize:clear',
  'permissions',
  'registry:build',
  'registry:watch',
  'remove',
  'route:cache',
  'route:clear',
  'route:list',
  'routes',
  'security:check',
  'session:flush',
  'start',
  'storage:link',
  'sync',
  'up',
  'upgrade',
  'list',
  'help',
]

/**
 * `@strutvane/auth` 0.2.0-next.2 (`src/commands.ts`, package.json `strutvane.commands`), read on
 * 2026-11-27 from auth `origin/main` 1c4029e. Present in apps with sign-in.
 */
export const AUTH_COMMANDS: readonly string[] = [
  'auth:migration',
  'auth:user:create',
  'tenant:create',
  'tenant:member:add',
]
