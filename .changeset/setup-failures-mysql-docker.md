---
"create-strutvane": patch
---

Setup names more failures by their cause (issue #25). In Docker mode, when `docker compose exec` never reaches the app (a stopped or missing app container, an engine that does not answer, Compose refusing its input), setup now says so with the fix (`node strut services:up`, start Docker Desktop) instead of showing Docker's line as an unexplained failure. On MySQL and MariaDB, a migration the framework reports as `migration_interrupted` is named as a failed migration with the framework's hint. Captured MySQL 8.4 and MariaDB 11.8 outputs (server down, refused login, no rights, a refused migration) are now tested like the PostgreSQL ones.
