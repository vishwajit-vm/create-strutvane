---
"create-strutvane": patch
---

Acceptance fixes from the 2026-12-15 run (no Docker, API-only, CI flags):

- `--sign-in none` is refused with its plan (B-20): such an app could never be called, because nothing could create the API token it requires. Use `--stack api --sign-in email` meanwhile.
- Your own server: a login that connects but has no rights (PostgreSQL `permission denied for database/schema`, MySQL `CREATE command denied`) gets the SQL that grants them, in the database and the migrate step, instead of "Unexpected error … report the bug" (B-14).
- Without a terminal, failure hints say `npm run setup` instead of "choose Retry"; the PostgreSQL row-level-security warning is given only when `node strut security:check` finds the role bypasses it; the "same project" command follows the connection in `.env` (B-15).
- A single-value flag given twice with different values is refused; unknown flags get "did you mean"; a bad project name is reported once, with a fixed name to use (B-21).
- `npm create strutvane@latest .` creates the app in the current folder when it is empty or holds only `.git`; a failed write keeps what was there (B-22).
- The `cd` in the summaries is relative to where you are, and left out inside the project (B-23, installer side).
