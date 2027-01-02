---
"create-strutvane": patch
---

`--cache-store redis` now gives the app the Redis cache store and Redis sessions (#60). Setup still writes `CACHE_STORE=file` first, because the `redis` store only exists once `@strutvane/redis` is installed and setup boots the app before that. After the add-on's installer and the migrations ran, setup asks Redis through the app (`node strut cache:forget … --store=redis`, which deletes one unused key) and, when it answers, sets `CACHE_STORE=redis` and `SESSION_DRIVER=redis` in `.env` and `.env.example` (sessions only when `config/session.ts` accepts `redis`; only the installer's `file` values are replaced). When Redis does not answer, nothing changes and the "Ready" summary says what to start and the two keys to set. The default answer still writes `CACHE_STORE=database`; the queue stays on the database.
