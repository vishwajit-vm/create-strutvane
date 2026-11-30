// TEST STAND-IN for @strutvane/framework/database (create-strutvane's tests only): Model() (with
// `Model.query().where(column, value).exists()`), defineSeeder() and defineFactory() in the
// shapes the strutvane-skeleton app uses. Factories and queries use the database the running
// `node strut db:seed` opened (useSeedingDatabase).
import { sqlValue } from './index.js'

/** Where the seeding database lives: one per process, shared by every copy of this module. */
const SEEDING = Symbol.for('strutvane.stand-in.seeding-database')

/** Called by the stand-in's db:seed with a handle that has insertOrIgnore(table, row). */
export function useSeedingDatabase(db) {
  globalThis[SEEDING] = db
}

/** The database of the running db:seed, or a clear error outside seeding. */
function seedingDatabase(what) {
  const db = globalThis[SEEDING]
  if (db === undefined) throw new Error(`${what} work only while seeding (stand-in).`)
  return db
}

/** Column names come from app code, never from input; refuse anything else all the same. */
const COLUMN = /^[A-Za-z_][A-Za-z0-9_]*$/

/** `Model.query().where(column, value).exists()`: the part of the query builder seeders use. */
function query(table) {
  const conditions = []
  const builder = {
    where(column, value) {
      if (!COLUMN.test(column)) throw new Error(`Not a column name: ${column} (stand-in).`)
      conditions.push(`${column} = ${sqlValue(value)}`)
      return builder
    },
    async exists() {
      const where = conditions.length === 0 ? '' : ` WHERE ${conditions.join(' AND ')}`
      const [count] = await seedingDatabase('Queries').column(
        `SELECT COUNT(*) FROM ${table}${where}`,
      )
      return String(count) !== '0'
    },
  }
  return builder
}

/** A model class for a table: `class User extends Model('users', { fillable, hidden }) {}`. */
export function Model(table, options = {}) {
  // A plain constructor function (the app extends it), with the static members the real Model has.
  function ModelBase() {}
  ModelBase.table = table
  ModelBase.options = options
  ModelBase.query = () => query(table)
  return ModelBase
}

/** Declare a seeder: `export default defineSeeder({ after?, async run({ db, env, call }) {} })`. */
export function defineSeeder(definition) {
  return definition
}

/** A tiny fake-data generator (the real one has many more). */
export const faker = {
  name: () => `Test Person ${Math.floor(Math.random() * 1000)}`,
}

let sequence = 0

/**
 * `defineFactory(User, ({ faker, sequence }) => ({ ... }))`, then `.count(5).create()` or
 * `.create({ email })` (attributes that win over the definition's).
 */
export function defineFactory(model, define) {
  const create = async (count, overrides = {}) => {
    const db = seedingDatabase('Factories')
    for (let index = 0; index < count; index += 1) {
      sequence += 1
      await db.insertOrIgnore(model.table, { ...define({ faker, sequence }), ...overrides })
    }
  }
  return {
    model,
    count: (count) => ({ create: (overrides) => create(count, overrides) }),
    create: (overrides) => create(1, overrides),
  }
}
