---
'create-strutvane': patch
---

Fixes from the 0.3 acceptance run:

- `--help` shows the `--features` default the installer really installs (`[none]` while the catalogue offers none of the default features), not `[log-viewer]` (G-10).
- `CACHE_STORE` and `QUEUE_CONNECTION` follow the cache answer that `strutvane.json` records: the default `database` answer uses the framework's database cache store and queue, and setup writes their table migrations (`node strut cache:table`, `node strut queue:table`; skipped when already there) (G-07).
- `config/auth.ts` writes `passwords.rejectCommon: true`: new apps refuse common passwords (decision #142).
- The vendored skeleton is updated: `/` is the UI in apps with a UI (sign-in, then the admin's home page), a complete 0.3 `.env.example` (mail, queue, server limits), and `npm test` migrates the test database first.
