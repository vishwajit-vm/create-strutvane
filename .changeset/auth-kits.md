---
"create-strutvane": patch
---

Choose an auth kit when creating an app (hub RFC-0030): `--auth-kit none|api|headless|basic|full` (also `--auth <kit>` after `--`), asked in Recommended mode, `full` by default. `none` creates an app without `@strutvane/auth`: no accounts, no admin, no tokens, and the generated APIs refuse every request until sign-in is added (`npm install @strutvane/auth`, then `node strut install:auth`). `api` (tokens and SPA sessions) and `headless` (the sign-in backend) have no admin screens; `basic` adds sign-in screens; `full` adds 2FA, passkeys, API tokens and teams. `config/auth.ts` is written from the kit's switches with a marker line for `node strut auth:kit`. Projects created before kits with "no sign-in" resume as the `none` kit.

New apps with sign-in depend on `@strutvane/auth` `^0.5.7`, the first release with the kits (`@strutvane/auth/kits`, `node strut auth:kit`); setup moves an older installed auth up to 0.5.7. A contract test keeps the installer's copy of the kit switches equal to the published `@strutvane/auth/kits`.
