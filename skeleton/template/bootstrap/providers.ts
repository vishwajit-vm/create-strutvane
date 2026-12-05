// The service providers that run at boot, in order (Laravel's bootstrap/providers.php). There is
// no auto-discovery from node_modules: a package's installer (`node strut install:<name>`) adds
// its provider here, so you can always see what runs.
// @strut:if auth not none
// Sign-in, sessions and the auth endpoints under /api/auth (node strut install:auth adds it).
import auth from '@strutvane/auth/provider'
// @strut:endif
import type { AnyProvider } from '@strutvane/framework'
import { AppServiceProvider } from '../app/providers/app.provider.ts'
// @strut:if auth not none
import { AuthMailServiceProvider } from '../app/providers/auth-mail.provider.ts'

// @strut:endif
// @strut:if auth is none

// @strut:endif
const providers: readonly AnyProvider[] = [
  AppServiceProvider,
  // @strut:if auth not none
  // Where auth's mail goes (app/mail/auth-mailer.ts); before auth, which uses it.
  AuthMailServiceProvider,
  auth,
  // @strut:endif
]

export default providers
