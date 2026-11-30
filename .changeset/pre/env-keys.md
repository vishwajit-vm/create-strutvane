---
"create-strutvane": patch
---

Generated `.env` and `.env.example` list every key the framework reads (decision #132), in every setup: all default-connection `DB_*` keys including the owner role for migrations (`DB_MIGRATION_URL`, `DB_MIGRATION_USERNAME`, `DB_MIGRATION_PASSWORD`), `DB_MIGRATION_REPLAY_TIMEOUT` and the production opt-outs `DB_UNSAFE_NO_TLS` / `DB_UNSAFE_PRIVILEGED_ROLE` (empty), `TRUST_PROXY=0`, and the `REDIS_*` keys (used once `@strutvane/redis` is installed). Values work without a server; secrets stay empty in `.env.example` and are generated into `.env` only. Docker-mode PostgreSQL runs migrations as the owner role its init script creates and the app as the plain role; Docker MySQL and your own server leave the owner-role keys empty, with a comment. Switching to SQLite keeps the database keys listed instead of commenting them out.
