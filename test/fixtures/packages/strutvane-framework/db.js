// SPIKE STUB of the framework's database connection layer (spike 11 owns the real one): how the app
// reaches its database from .env, for every engine and both setups (Docker, or your own server:
// XAMPP, WAMP, MAMP, Laragon, Postgres.app, a local install, remote/cloud). Like the real framework
// it never creates a database or roles: there is no `db:prepare` (the real framework has none).
//
// Rules:
// - DB_CONNECTION is mysql | mariadb | pgsql | sqlite ("postgres" is accepted as pgsql);
// - DB_URL, when set, wins over DB_HOST/DB_PORT/DB_DATABASE/DB_USERNAME/DB_PASSWORD;
// - DB_SOCKET replaces host:port; DB_SSLMODE is disable | prefer | require | verify-ca | verify-full
//   (prefer: TLS when the server offers it), DB_SSL_CA the CA file for verify-*;
// - a password is never printed: errors say what went wrong in plain words, never the value.
import { readFileSync } from 'node:fs'

/** Exit code of `node strut ...` when the database cannot be reached (the installer offers Retry). */
export const UNREACHABLE = 3

/** A friendly failure: what went wrong and how to fix it, plus a stable `kind` for the installer. */
export class DatabaseError extends Error {
  constructor(kind, message, code = 1) {
    super(message)
    this.kind = kind
    this.code = code
  }
}

/**
 * The engine family from DB_CONNECTION: 'mysql' (MySQL and MariaDB), 'postgres' or 'sqlite'.
 * MariaDB speaks the MySQL protocol; the real ORM grammar handles the few SQL differences.
 */
export function dialectOf(connection) {
  if (connection === 'mysql' || connection === 'mariadb') return 'mysql'
  if (connection === 'pgsql' || connection === 'postgres') return 'postgres'
  if (connection === 'sqlite') return 'sqlite'
  throw new DatabaseError(
    'config',
    `DB_CONNECTION=${connection} is not one of: mysql, mariadb, pgsql, sqlite. Fix it in .env.`,
  )
}

/** The parts of DB_URL (mysql://, mariadb://, postgres://, postgresql://), or undefined. */
function fromUrl(text) {
  if (!text) return undefined
  let url
  try {
    url = new URL(text)
  } catch {
    // Never echo the URL: it holds the password.
    throw new DatabaseError(
      'config',
      'DB_URL in .env is not a valid URL (for example mysql://user:password@127.0.0.1:3306/my_app).',
    )
  }
  return {
    host: url.hostname,
    port: url.port === '' ? undefined : Number(url.port),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: decodeURIComponent(url.pathname.replace(/^\//, '')),
    sslmode: url.searchParams.get('sslmode') ?? undefined,
  }
}

/**
 * Connection settings for one role from .env. Roles: 'migrate' uses DB_MIGRATION_* when set
 * (PostgreSQL owner role), everything else the app user.
 */
export function connectionSettings(env, role) {
  const dialect = dialectOf(env.DB_CONNECTION)
  const url = fromUrl(env.DB_URL)
  const migrate = role === 'migrate' && env.DB_MIGRATION_USERNAME
  return {
    dialect,
    flavor: env.DB_CONNECTION === 'mariadb' ? 'mariadb' : dialect,
    host: url?.host || env.DB_HOST || '127.0.0.1',
    port: Number(url?.port ?? env.DB_PORT ?? (dialect === 'postgres' ? 5432 : 3306)),
    user: migrate ? env.DB_MIGRATION_USERNAME : (url?.user ?? env.DB_USERNAME),
    password: migrate
      ? (env.DB_MIGRATION_PASSWORD ?? '')
      : (url?.password ?? env.DB_PASSWORD ?? ''),
    database: url?.database || env.DB_DATABASE,
    socket: env.DB_SOCKET || undefined,
    sslmode: url?.sslmode ?? env.DB_SSLMODE ?? 'prefer',
    sslCa: env.DB_SSL_CA || undefined,
  }
}

/** Node TLS options for an sslmode (prefer is tried with TLS first, see connect()). */
function tlsOptions(settings) {
  if (settings.sslmode === 'disable') return false
  const ca = settings.sslCa ? readFileSync(settings.sslCa, 'utf8') : undefined
  if (settings.sslmode === 'verify-ca' || settings.sslmode === 'verify-full') {
    return {
      ...(ca ? { ca } : {}),
      rejectUnauthorized: true,
      // verify-ca checks the authority only; verify-full also the host name (Node's default).
      ...(settings.sslmode === 'verify-ca' ? { checkServerIdentity: () => undefined } : {}),
    }
  }
  // prefer / require: encrypt, without checking who signed the certificate (libpq's meaning).
  return { rejectUnauthorized: false }
}

/** Errors that mean "nothing answers" rather than "it answered no". */
const UNREACHABLE_CODES = new Set([
  'ECONNREFUSED',
  'ENOTFOUND',
  'ETIMEDOUT',
  'EHOSTUNREACH',
  'EAI_AGAIN',
  'PROTOCOL_CONNECTION_LOST',
  'ENOENT',
])

/**
 * Turn a driver error into plain words with a stable kind. Never includes a password: driver
 * messages name the user and host at most.
 */
export function explainError(error, settings) {
  const label =
    settings.flavor === 'mariadb'
      ? 'MariaDB'
      : settings.dialect === 'postgres'
        ? 'PostgreSQL'
        : 'MySQL'
  const where = settings.socket
    ? `the socket ${settings.socket}`
    : `${settings.host}:${settings.port}`
  const code = error?.code ?? ''
  const message = String(error?.message ?? error)
  if (code === 'ECONNREFUSED' || code === 'ENOENT') {
    const mamp =
      process.platform === 'darwin' && settings.port === 3306
        ? ' (MAMP uses port 8889: set DB_PORT=8889)'
        : ''
    // Docker mode: the database is the "db" service of this project's containers.
    if (settings.host === 'db')
      return new DatabaseError(
        'refused',
        `${label} in Docker is not answering at ${where}. Start the containers: node strut services:up`,
        UNREACHABLE,
      )
    return new DatabaseError(
      'refused',
      `Nothing is listening at ${where}: is ${label} running? Start it in your XAMPP/WAMP/MAMP/Laragon control panel or as a service${mamp}.`,
      UNREACHABLE,
    )
  }
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN')
    return new DatabaseError(
      'not-found',
      `The host name "${settings.host}" was not found. Check DB_HOST (or the host in DB_URL).`,
      UNREACHABLE,
    )
  if (code === 'ETIMEDOUT' || code === 'EHOSTUNREACH' || /timeout/i.test(message)) {
    return new DatabaseError(
      'timeout',
      `${label} at ${where} did not answer in time: a firewall, VPN or the wrong host?`,
      UNREACHABLE,
    )
  }
  if (
    code === 'ER_ACCESS_DENIED_ERROR' ||
    code === '28P01' ||
    code === '28000' ||
    /password authentication failed|access denied for user/i.test(message)
  ) {
    return new DatabaseError(
      'auth',
      `${label} refused the login for user "${settings.user}": wrong user name or password (DB_USERNAME / DB_PASSWORD in .env).`,
      4,
    )
  }
  if (code === 'ER_BAD_DB_ERROR' || code === '3D000')
    return new DatabaseError(
      'bad-db',
      `The database "${settings.database}" does not exist on ${label} at ${where}. Create it once (npm run setup prints the SQL), then run: npm run setup`,
      5,
    )
  if (/^HANDSHAKE_|SSL|TLS|certificate|self[- ]signed/i.test(`${code} ${message}`)) {
    return new DatabaseError(
      'tls',
      `The encrypted (TLS) connection to ${label} failed: ${message.replace(/\s+/g, ' ').slice(0, 160)}. Check DB_SSLMODE and DB_SSL_CA, or use DB_SSLMODE=disable for a server on this computer.`,
      6,
    )
  }
  if (UNREACHABLE_CODES.has(code))
    return new DatabaseError('refused', `Cannot reach ${label} at ${where} (${code}).`, UNREACHABLE)
  return new DatabaseError(
    'other',
    `${label} said: ${message.replace(/\s+/g, ' ').slice(0, 200)}`,
    1,
  )
}

/** Load a driver installed with the app, with a fix when it is missing. */
async function loadDriver(name) {
  try {
    return await import(name)
  } catch {
    throw new DatabaseError('config', `The ${name} package is not installed. Run: npm run setup`)
  }
}

/** Is this a "the server has no TLS" refusal (then sslmode=prefer falls back to plain)? */
const noTlsOnServer = (error) =>
  /does not support (ssl|secure)|server does not support ssl|HANDSHAKE_NO_SSL_SUPPORT/i.test(
    `${error?.code ?? ''} ${error?.message ?? ''}`,
  )

/**
 * Open a connection. A failure is a DatabaseError in plain words; `driverMessage` keeps the
 * driver's own message, which the real framework reports as is (`migrate:status --json`).
 */
export async function connect(settings, { database = settings.database } = {}) {
  const attempt = async (ssl) => {
    if (settings.dialect === 'mysql') {
      const mysql = await loadDriver('mysql2/promise')
      const connection = await mysql.createConnection({
        ...(settings.socket
          ? { socketPath: settings.socket }
          : { host: settings.host, port: settings.port }),
        user: settings.user,
        password: settings.password,
        ...(database ? { database } : {}),
        ...(ssl ? { ssl } : {}),
        connectTimeout: 5000,
      })
      return {
        dialect: 'mysql',
        exec: async (sql, params) => void (await connection.query(sql, params)),
        column: async (sql, params) =>
          (await connection.query(sql, params))[0].map((row) => String(Object.values(row)[0])),
        rows: async (sql, params) => (await connection.query(sql, params))[0],
        close: async () => connection.end(),
      }
    }
    const { default: pg } = await loadDriver('pg')
    const client = new pg.Client({
      host: settings.socket ?? settings.host,
      port: settings.port,
      user: settings.user,
      password: settings.password,
      database: database ?? 'postgres',
      ssl,
      connectionTimeoutMillis: 5000,
    })
    try {
      await client.connect()
    } catch (error) {
      await client.end().catch(() => {})
      throw error
    }
    return {
      dialect: 'postgres',
      exec: async (sql, params) => void (await client.query(sql, params)),
      column: async (sql, params) =>
        (await client.query(sql, params)).rows.map((row) => String(Object.values(row)[0])),
      rows: async (sql, params) => (await client.query(sql, params)).rows,
      close: async () => client.end(),
    }
  }
  const tls = settings.socket ? false : tlsOptions(settings)
  try {
    try {
      return await attempt(tls)
    } catch (error) {
      // sslmode=prefer: TLS when offered, plain otherwise (a fresh XAMPP MySQL has no TLS).
      if (settings.sslmode === 'prefer' && tls && noTlsOnServer(error)) return await attempt(false)
      throw error
    }
  } catch (error) {
    if (error instanceof DatabaseError) throw error
    const explained = explainError(error, settings)
    explained.driverMessage = String(error?.message ?? error)
    throw explained
  }
}
