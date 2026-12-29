---
"create-strutvane": patch
---

New MySQL apps install and migrate again (acceptance A-01, #39). `@strutvane/framework` 0.5.9 needs `mysql2 >=3.27.0` (a security advisory), but new apps pinned `mysql2 3.24.6`, so `npm install` stopped with ERESOLVE. The database drivers are now written as a caret range at the framework's peer floor (`mysql2 ^3.27.0`, `pg ^8.23.1`). In Docker mode the MySQL `db` service is reached with `DB_SSLMODE=require`: MySQL 8.4 serves its own TLS, and its `caching_sha2_password` sign-in needs TLS once mysql2 no longer fetches the server's key over plaintext (it failed with `PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED`). PostgreSQL in Docker keeps `disable`. The vendored skeleton also writes daily logs to `storage/logs/strutvane-<day>.log` instead of a `strutvane.log` folder (skeleton#26).
