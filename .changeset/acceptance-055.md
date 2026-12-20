---
"create-strutvane": patch
---

Acceptance fixes on the 0.5 line (2026-12-15 run), installer side:

- A login that connects but lacks rights (PostgreSQL 42501, MySQL access denied) now shows the framework's own `database_permission_denied` report (framework 0.5.6+, exit code 5): its message, the GRANT statements from its hint one per line, the hint itself, a note that the test database needs the same rights, and the command that continues setup. The framework offers the app's runtime role only CONNECT (ADR-0007 rule 4), so the installer no longer proposes making that role the database owner when the framework has spoken; its own SQL stays as the fallback for older output (B-14).
- `config/api.ts` mentions `VITE_API_URL` only in apps with a UI, and says how to make an API token (`node strut auth:token:create`, with `--team` in a teams app) when API tokens are on (B-18, B-16).
- The "Ready" box has an "API token" line with `node strut auth:token:create <admin> --name "CI"` for apps with API tokens (B-16, B-19).
- Every printed `cd` uses forward slashes and shell-safe quoting (single quotes when a folder name holds `$`, a backtick or `!`), for every target form: a name, `.`, and `--resume` with a relative, nested or absolute folder; the "same error again" hint quotes a folder with spaces (B-23).
- New apps depend on `@strutvane/framework` `^0.5.6` and `@strutvane/auth` `^0.5.3` (ui and the designs stay `^0.5.0`); setup moves an older installed framework or auth up to those versions.
