---
"create-strutvane": patch
---

Acceptance fixes from the 2026-12-15 run (no Docker, API-only, CI flags):

- `--sign-in none` is refused with its plan (B-20): such an app could never be called, because nothing could create the API token it requires. Use `--stack api --sign-in email` meanwhile.
- Your own server: a login that connects but has no rights (PostgreSQL `permission denied for database/schema`, MySQL `CREATE command denied`) gets the SQL that grants them, in the database and the migrate step, instead of "Unexpected error … report the bug" (B-14).
- Without a terminal, failure hints say `npm run setup` instead of "choose Retry"; the PostgreSQL row-level-security warning is given only when `node strut security:check` finds the role bypasses it; the "same project" command follows the connection in `.env` (B-15).
- A single-value flag given twice with different values is refused; unknown flags get "did you mean"; a bad project name is reported once, with a fixed name to use (B-21).
- `npm create strutvane@latest .` creates the app in the current folder when it is empty or holds only `.git`; a failed write keeps what was there (B-22).
- A teammate's `npm run setup` in a fresh clone works the same day an installer is released (B-23). The app's `.npmrc` holds new releases back a day and exempts Strutvane's own packages, but `npm exec` ignored that exemption for the installer it runs, so setup failed with "No matching version found for create-strutvane@… with a date before …" and needed `npm_config_min_release_age=0`. `strut.js` now fetches the exact recorded installer version with `npm pack` (which honours the exemption) and runs that tarball; its dependencies still follow the one-day rule (skeleton vendored at 3584ee6).
- The `cd` in the summaries is relative to where you are, and left out inside the project (for example a clone whose folder has another name).
- Docker's "What's next" and "Ask Gordon" hints no longer appear in setup output or logs: everything the installer runs gets `DOCKER_CLI_HINTS=false`.
