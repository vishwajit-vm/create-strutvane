---
"create-strutvane": patch
---

`--admin-password generate` now says what really happens (acceptance H-07, #13): the generated password is shown once, at the end, only in an interactive run; with `--yes`, in CI or without a terminal it is never printed (logs are kept), and the Ready box says so and gives `node strut auth:user:password <email>`. The help line, the question and the README say the same.

The bundled package catalogue is rebuilt from the hub's catalogue tool and live npm data for framework 0.4 (#14). It now offers the add-ons whose published `latest` accepts framework 0.4: `@strutvane/health` 0.2.0, `@strutvane/redis` 0.2.0 and `@strutvane/social-login` 0.3.0 (so the social login, cache store and package questions are asked again; picking one adds the dependency, and the "Ready" box gives a `Finish: node strut add <package>` line for each, the step that runs its installer). The old snapshot was the spike 21 seed, where no package was published.

The vendored skeleton is refreshed to strutvane-skeleton eae5e15: its comments name `node strut add <name>` instead of the nonexistent `install:*` commands.
