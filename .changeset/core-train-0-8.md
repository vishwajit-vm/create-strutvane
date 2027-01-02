---
"create-strutvane": minor
---

New apps start on framework 0.8 and the Strata design.

- Generated apps depend on `@strutvane/framework` `^0.8.0`, `@strutvane/auth` `^0.5.11` and `@strutvane/ui` `^0.6.3`, the first auth and ui releases that accept framework 0.8. Setup checks the installed copies against the same floors.
- Strata (`@strutvane/design-strata` `^0.5.4`), the official design, is the default: the design question lists it first and `--yes` picks it. `--design crisp` (`^0.5.2`) and `--design vivid` (`^0.6.0`) stay available.
- The vendored skeleton is the framework 0.8 one: `.env.example` says `APP_URL` must be https in production and shows the `APP_REQUIRE_HTTPS=false` opt-out, lists `DB_SERVER_PUBLIC_KEY` / `DB_ALLOW_PUBLIC_KEY_RETRIEVAL` for MySQL 8 without TLS, and `config/filesystems.ts` explains 0.8's file modes and disk kinds.
- The add-on catalogue is rebuilt from live npm (hub catalogue tool, 2027-01-02): question 22 and the questions that bring a package offer the 29 add-ons whose releases accept framework 0.8, now including form-builder, translations and workflows.
