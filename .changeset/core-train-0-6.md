---
'create-strutvane': minor
---

New apps start on the 0.6 core train: `@strutvane/framework`, `@strutvane/auth` and `@strutvane/ui` `^0.6.0` (the designs keep `^0.5.0`; their 0.5.x patches accept ui 0.6). Setup's minimum versions move with them, so a reused `node_modules` with a 0.5 framework is upgraded. Framework 0.6 stops `node strut start` in production when `APP_URL` is not https.
