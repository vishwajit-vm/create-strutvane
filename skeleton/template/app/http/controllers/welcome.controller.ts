// GET /: the first page of a fresh API-only app (Laravel's welcome page): the app's name and links
// to what it serves. Replace it with your own. (Apps with a UI have no such route: `/` is the UI.)
import { config, type HttpContext } from '@strutvane/framework'

export class WelcomeController {
  __invoke(ctx: HttpContext): Response {
    const name = escapeHtml(String(config('app.name')))
    return ctx.html(
      `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${name}</title></head>` +
        `<body><main><h1>${name}</h1><p>Your Strutvane app is running.</p>` +
        '<ul>' +
        '<li>API health: <a href="/api/health">/api/health</a></li>' +
        '<li>Health check for load balancers: <a href="/up">/up</a></li>' +
        '</ul>' +
        '<p>Next: <code>node strut make:migration create_posts_table</code>, then ' +
        '<code>node strut migrate</code> serves a CRUD API at <code>/api/posts</code>. ' +
        'Every command: <code>node strut list</code>.</p>' +
        '</main></body></html>',
    )
  }
}

/** Escape text for HTML: the app name comes from .env, so it is never trusted as markup. */
function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}
