/**
 * The npm dist-tags a command printed by the installer may name (`npm create strutvane@<tag>`,
 * `npx create-strutvane@<tag>`), so test/printed-commands.test.ts can check that every printed
 * install command resolves.
 *
 * Read 2026-12-01 with `npm view create-strutvane dist-tags` and `npm view strutvane dist-tags`:
 * `latest` and `reserved` (the name placeholder, never something to install). The `next` tags were
 * removed that day, after hub decision #131 (every pre-1.0 release goes to `latest`). Refresh this
 * list only from the registry, never from memory.
 *
 * @module
 */
export const NPM_DIST_TAGS: readonly string[] = ['latest']
