/**
 * The catalogue add-ons whose `latest` on npm accepts framework 0.5 (its `strutvane.compat`),
 * checked with `npm view <package> versions strutvane.compat --json` on 2026-12-13.
 *
 * Why pinned: the normal suite runs offline. `test/catalogue.test.ts` asserts every package here
 * is offered by the shipped snapshot (acceptance N-07: inspector, observability and
 * queue-dashboard were released but hidden), and its opt-in registry test
 * (`STRUT_E2E_REGISTRY=1`) re-checks this list against npm, so a new release shows up as a
 * failing test instead of a silently missing add-on. Update it with the catalogue snapshot.
 */
export const RELEASED_ON_NPM: readonly string[] = Object.freeze([
  '@strutvane/charts',
  '@strutvane/dashboards',
  '@strutvane/health',
  '@strutvane/import-export',
  '@strutvane/inspector',
  '@strutvane/log-viewer',
  '@strutvane/observability',
  '@strutvane/queue-dashboard',
  '@strutvane/redis',
  '@strutvane/search',
  '@strutvane/social-login',
])
