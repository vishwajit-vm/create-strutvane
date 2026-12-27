# feat/strata-default: Strata becomes the default design (held)

Branch off `origin/main` 60b08dc. Patch changeset `.changeset/strata-default-design.md` (patch, so
the installer stays on the 0.5 core-train line; no `changeset version`: the coordinator versions
and merges).

## Why
The lead decided on 2026-12-21 that `@strutvane/design-strata` replaces Crisp as the default design
for new apps; Crisp and Vivid stay available.

## Held until
- `@strutvane/design-strata` is on npm. Its repo records the first release as **0.5.0**
  (`RELEASE-READINESS.md`, PR strutvane-design-strata#1), so the range is `^0.5.0` (`UI_RANGE`).
- skeleton PR (branch `feat/strata-design`, commit 02db4be) is merged; then re-vendor from the
  merge commit (`npm run vendor:skeleton -- --ref <sha>`) so `skeleton/vendor.json` names `main`.
- The framework's `node strut design:use` only knows `crisp|vivid` (framework `DESIGNS` in
  `src/console/commands/design.ts`); generated `config/ui.ts` now says `<strata|crisp|vivid>`.
- The hub catalogue source (`catalogue/source.json`) gains the Strata entry, or the next rebuild of
  `src/data/catalogue.json` drops it (the entry here is hand-added, modelled on Crisp's).

## Done
- `options.ts`: `DESIGNS` = strata (default, "recommended"), crisp, vivid; `DEFAULTS.design` strata.
- `version.ts`: `DESIGN_PACKAGES`, the one list of design packages; `CORE_RANGES`, `CORE_TRAIN` and
  `MINIMUM_VERSIONS` derive their design rows from it. A test keeps it equal to `DESIGNS`.
- `skeleton/app.ts`: the API-only fallback answer is `DEFAULTS.design`, not a literal.
- Catalogue: Strata entry (kind design, 0.5.0, "(default)"); Crisp loses "(default)".
- Vendored skeleton at 02db4be (skeleton `main` 6ce501a + Strata; brings main's APP_REQUIRE_HTTPS
  docs and framework ^0.5.7 / auth ^0.5.4 template ranges too).
- Tests, README, CLAUDE.md.

## How to verify
`npm ci && npm run ci`. Just these: `npx vitest run test/design.test.ts test/catalogue.test.ts`.

## Verification (2026-12-28, Windows, CPU-capped; no full local gate tonight, the lead's PC overheated)
- `tsc --noEmit` clean; `biome check .` clean apart from main's existing 1 warning / 1 info.
- Targeted `vitest run` (design, catalogue, questions, registry, install-versions, skeleton-render,
  state-and-files, env-and-templates, generated-files, generated-apps, main-flow, acceptance-0-5-5,
  acceptance-1215, vendored-skeleton, env-keys, printed-commands, availability, options-and-flags):
  18 files, 522 passed, 3 skipped.
- The full gate (Linux, Windows, macOS, repeat-3x) is GitHub CI on the draft PR; run the local gate
  3x before taking it out of draft.
