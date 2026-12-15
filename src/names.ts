/**
 * Names derived from the project name: database, users, roles, test database, Compose project.
 *
 * Why one module: the env file, the compose file, the init scripts and the options defaults must
 * agree on every name, or the database would be created under one name and used under another.
 *
 * @module
 */
import { randomBytes } from 'node:crypto'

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
 * The plain Docker Compose project name for an app (`.env.example`): lowercase letters, digits and
 * `-` only (`_` becomes `-`, leading dashes go), so it always matches {@link COMPOSE_NAME_PATTERN}.
 *
 * @example
 * composeProjectName('acme.portal') // 'acme-portal'
 */
export function composeProjectName(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9-]/g, '-')
      .replace(/^-+/, '') || 'app'
  )
}

/** Docker's rule for a Compose project name, kept stricter: no `_`, never a leading `-`. */
export const COMPOSE_NAME_PATTERN: RegExp = /^[a-z0-9][a-z0-9-]*$/

/**
 * A NEW project's Docker Compose name (create-strutvane issue #20): the folder name plus six
 * random hex digits, written into `.env` once. Two projects never share containers, volumes or a
 * network, even with the same folder name, and even when a new project is made at the path an
 * older (moved) project used: a name derived from the path would point it at that project's data.
 * Moving the folder keeps the stored name (and its data); a restored `.env` gets a new name.
 *
 * @example
 * newComposeName('Shop') // 'shop-' + six random hex digits, like 'shop-3fa91c'
 */
export function newComposeName(
  name: string,
  code: string = randomBytes(3).toString('hex'),
): string {
  const base = composeProjectName(name).replace(/^-+/, '').replace(/-+$/, '') || 'app'
  return `${base}-${code}`
}

/**
 * Is this a name the installer could have made for a new project (`<name>-<6 hex>`)? A plain name
 * (`shop`, from an older installer or typed by hand) may be shared by several folders.
 *
 * @example
 * hasOwnCode('shop-3fa91c') // true
 * hasOwnCode('shop') // false
 */
export function hasOwnCode(project: string): boolean {
  return /-[0-9a-f]{6}$/.test(project)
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
