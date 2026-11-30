---
"create-strutvane": patch
---

"Your own database server" setups work with the real framework: setup checked the server with `node strut db:prepare`, a command the framework does not have, so that install path always failed. It now checks the login and the database with the framework's `node strut migrate:status --json`. Setup no longer creates databases or PostgreSQL roles (the framework has no command for it): a missing database, or a login without rights on it, stops setup (fail closed, Retry / Skip / Stop) with the exact SQL an administrator runs once for the app's and the test database, and a refused login offers "Change the connection details". The login you typed stays in `.env`. Generated READMEs, deploy notes and Dockerfiles no longer mention `node strut docker:prod` (it never existed); the files are yours to edit.
