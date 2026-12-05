// Every config file, keyed by file name: `config('app.name')` reads config/app.ts.
// bootstrap/app.ts hands this object to `.withConfig(...)`. A new config file needs one line here:
// a file that is not listed is never loaded, so nothing in it applies.
//
// config/tenancy.ts, config/auth.ts and config/ui.ts are plain data (the CLI reads them directly
// too), so they are wrapped in defineConfig here. Packages read them from this tree: auth stops the
// boot if config/auth.ts exists but is missing here, instead of quietly using its defaults.
import { type ConfigFiles, defineConfig } from '@strutvane/framework'
import app from './app.ts'
// @strut:if auth not none
import authSettings from './auth.ts'
// @strut:endif
import cache from './cache.ts'
import database from './database.ts'
import filesystems from './filesystems.ts'
import logging from './logging.ts'
import session from './session.ts'
import tenancySettings from './tenancy.ts'
// @strut:if ui not none
import uiSettings from './ui.ts'
// @strut:endif

export default {
  app,
  // @strut:if auth not none
  auth: defineConfig(() => authSettings),
  // @strut:endif
  cache,
  database,
  filesystems,
  logging,
  session,
  tenancy: defineConfig(() => tenancySettings),
  // @strut:if ui not none
  ui: defineConfig(() => uiSettings),
  // @strut:endif
} satisfies ConfigFiles
