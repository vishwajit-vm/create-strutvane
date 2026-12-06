---
"create-strutvane": minor
---

New apps are created on the 0.4 core train: `@strutvane/framework`, `@strutvane/auth`, `@strutvane/ui` and the chosen design (`@strutvane/design-crisp` or `@strutvane/design-vivid`) are all `^0.4.0` in the generated `package.json`, and catalogue packages are checked against framework 0.4.0.

Framework 0.4 takes the relations an app can include (`?include=`) from the model's own methods, written into `.strutvane/resources.json` by `node strut migrate`. The installer already runs `migrate` during setup, so a new app has that file from the start.

Existing apps are not changed. To move an app from 0.3 to 0.4, put the five packages above on `^0.4.0` together, run `npm install`, then `node strut migrate`.
