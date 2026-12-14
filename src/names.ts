/**
 * Names derived from the project name: database, users, roles, test database, Compose project.
 *
 * Why one module: the env file, the compose file, the init scripts and the options defaults must
 * agree on every name, or the database would be created under one name and used under another.
 *
 * @module
 */
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'

/**
 * `my-app` → `my_app`: safe as a database or user name everywhere. MySQL user names are limited to
 * 32 characters, so the result is cut there.
 *
 * @example
 * sqlIdentifier('acme-portal') // 'acme_portal'
 * sqlIdentifier('9lives')      // 'app_9lives'
 */
export function sqlIdentifier(name: string): string {
  const id = name
    .replace(/[^a-z0-9]+/gi, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase()
  const safe = /^[a-z]/.test(id) ? id : `app_${id}`
  return safe.slice(0, 32)
}

/**
 * The test database: the dev database name plus `_test` (Laravel Sail's `testing` idea).
 *
 * @example
 * testDatabaseName('acme-portal') // 'acme_portal_test'
 */
export function testDatabaseName(name: string): string {
  return `${sqlIdentifier(name).slice(0, 27)}_test`
}

/**
 * The Docker Compose project name (`-p`): lowercase letters, digits, `-` and `_` only.
 * One name per app keeps two apps' containers and volumes apart.
 *
 * @example
 * composeProjectName('acme.portal') // 'acme-portal'
 */
export function composeProjectName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9_-]/g, '-')
}

/**
 * A short, stable code for a project folder: the first 6 hex digits of the SHA-256 of its
 * absolute path (lower-cased on Windows, where paths ignore case). The app's `strut.js` uses the
 * same rule when it suggests a name (strutvane-skeleton `folderHash`).
 *
 * @example
 * folderCode('/home/ana/work/shop', 'linux') // six hex digits, the same on every run
 */
export function folderCode(
  directory: string,
  platform: NodeJS.Platform = process.platform,
): string {
  const path = platform === 'win32' ? resolve(directory).toLowerCase() : resolve(directory)
  return createHash('sha256').update(path).digest('hex').slice(0, 6)
}

/**
 * The Docker Compose project name a NEW project gets (create-strutvane issue #20): the folder
 * name plus {@link folderCode}, so two projects with the same folder name in different places
 * (`~/a/shop`, `~/b/shop`) never share containers, volumes or a network, even when both run.
 *
 * Why the path and not a random code: the same folder gets the same name again (a deleted `.env`
 * restored by setup finds its own volumes), and the name says which folder it belongs to. It is
 * written into `.env` once; moving the folder later keeps the stored name (and its data).
 * Projects made by an older installer keep the plain name stored in their `.env`.
 *
 * @example
 * uniqueComposeName('Shop', '/home/ana/work/shop') // 'shop-' + six hex digits
 */
export function uniqueComposeName(
  name: string,
  directory: string,
  platform: NodeJS.Platform = process.platform,
): string {
  return `${composeProjectName(name)}-${folderCode(directory, platform)}`
}

/**
 * The PostgreSQL role names in Docker mode: `<id>_owner` owns the tables (migrations), `<id>_app`
 * only reads and writes rows (the app and the tests), so row-level security applies to the app.
 *
 * @example
 * postgresRoles('acme-portal') // { owner: 'acme_portal_owner', app: 'acme_portal_app' }
 */
export function postgresRoles(name: string): { readonly owner: string; readonly app: string } {
  const id = sqlIdentifier(name).slice(0, 26)
  return { owner: `${id}_owner`, app: `${id}_app` }
}
