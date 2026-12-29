---
"create-strutvane": patch
---

New apps use Strata, the official Strutvane design (`@strutvane/design-strata` 0.5), by default (hub ADR-0024 / RFC-0028). The design question lists Strata first and pre-selects it, and Recommended setups and `--yes` pick it. The default is a named field (`DEFAULT_DESIGN`), so reordering the list can never change it. Crisp and Vivid stay available: scripts that need Crisp's quieter look pass `--design crisp` (or `--design vivid`). Existing apps keep their design. The vendored skeleton is refreshed to the commit that adds Strata, and the bundled catalogue (rebuilt from the hub catalogue tool) lists Strata as the default design and Crisp as the choice for dense data.
