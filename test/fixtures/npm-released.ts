/**
 * The catalogue add-ons whose `latest` on npm accepts framework 0.5.9 (its `strutvane.compat`),
 * checked with `npm view <package> peerDependencies strutvane --json` on 2026-12-29 (the 2026-12-13
 * list plus the fifteen add-ons first released on 2026-12-28/29). form-builder, workflows,
 * translations, resource-views, files and the other names still hold only the
 * `0.0.0-reserved.0` placeholder, so they are not here.
 *
 * Why pinned: the normal suite runs offline. `test/catalogue.test.ts` asserts every package here
 * is offered by the shipped snapshot (acceptance N-07: inspector, observability and
 * queue-dashboard were released but hidden), and its opt-in registry test
 * (`STRUT_E2E_REGISTRY=1`) re-checks this list against npm, so a new release shows up as a
 * failing test instead of a silently missing add-on. Update it with the catalogue snapshot.
 */
export const RELEASED_ON_NPM: readonly string[] = Object.freeze([
  '@strutvane/activity-log',
  '@strutvane/agent-tools',
  '@strutvane/api-explorer',
  '@strutvane/backup',
  '@strutvane/charts',
  '@strutvane/comments',
  '@strutvane/dashboards',
  '@strutvane/feature-flags',
  '@strutvane/health',
  '@strutvane/import-export',
  '@strutvane/inspector',
  '@strutvane/log-viewer',
  '@strutvane/mail-templates',
  '@strutvane/media-library',
  '@strutvane/notification-channels',
  '@strutvane/oauth-server',
  '@strutvane/observability',
  '@strutvane/pdf',
  '@strutvane/privacy',
  '@strutvane/queue-dashboard',
  '@strutvane/redis',
  '@strutvane/search',
  '@strutvane/settings',
  '@strutvane/social-login',
  '@strutvane/tags',
  '@strutvane/webhooks',
])
