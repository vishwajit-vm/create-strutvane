// Builds the application (Laravel's bootstrap/app.php). `node strut dev`, `node strut start` and
// every `node strut` command load this file and take its default export.
//
// The health route /up is built in: it answers {"status":"ok"} to GET and HEAD, also during
// maintenance, so hosts, load balancers and a Dockerfile HEALTHCHECK can call it.
import { dirname } from 'node:path'
import { Application } from '@strutvane/framework'
import config from '../config/index.ts'
import api from '../routes/api.ts'
import web from '../routes/web.ts'
import providers from './providers.ts'

export default Application.configure({ basePath: dirname(import.meta.dirname) })
  .withConfig(config)
  .withProviders(providers)
  // The API lives under /api, like Laravel. To version it (for example /api/v2), change it here
  // and in config/api.ts, together.
  // @strut:if auth not none
  // @strutvane/auth answers under it, at /api/auth.
  // @strut:endif
  // @strut:if ui not none
  // The UI calls /api while VITE_API_URL is unset: set VITE_API_URL in .env to the new path too.
  // @strut:endif
  .withRouting({ web, api, apiPrefix: '/api', health: '/up' })
  .withMiddleware((_middleware) => {
    // App-wide middleware settings. CSRF exceptions match the full path, /api included, for
    // callbacks a third party posts to:
    // _middleware.validateCsrfTokens({ except: ['api/webhooks/*'] })
    //
    // A signed-in write (POST, PUT, PATCH, DELETE with the session cookie) that carries an Origin
    // header must come from this app's own origin (APP_URL), or it gets 419 csrf_token_mismatch.
    // The UI is served on that origin, so nothing is needed for it. A front end on another origin
    // goes in `origins` (exactly scheme://host[:port]; it still sends the X-XSRF-TOKEN header),
    // and in `trustedOrigins` in config/auth.ts so it can sign in:
    // _middleware.validateCsrfTokens({ origins: ['https://spa.example.com'] })
  })
  .withExceptions((_exceptions) => {
    // How errors are reported and rendered, for example:
    // _exceptions.dontReport([PaymentDeclined])
  })
  .create()
