// Browser routes. In a full app the React UI (resources/ui) is served next to these: by Vite in
// `node strut dev`, from the built files in production. A route here wins over a UI page.
import { defineRoutes } from '@strutvane/framework'
// @strut:if ui is none
import { WelcomeController } from '../app/http/controllers/welcome.controller.ts'
// @strut:endif

export default defineRoutes(
  // @strut:if ui is none
  // `/` is a welcome page with links (this app has no UI; Laravel's welcome page).
  (router) => [router.get('/', WelcomeController).name('welcome')],
  // @strut:endif
  // @strut:if ui not none
  // `/` belongs to the UI: the admin's home page, after the sign-in screen when signed out (signing
  // in at /login lands there too). Add pages of your own in resources/ui/main.tsx, or routes here.
  [],
  // @strut:endif
)
