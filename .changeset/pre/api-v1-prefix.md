---
"create-strutvane": patch
---

The API of a new app is served under `/api/v1` everywhere, as the skeleton's `bootstrap/app.ts` (`apiPrefix`), `@strutvane/auth` (`/api/v1/auth`) and the UI (`VITE_API_URL`) already say: `config/api.ts` (`prefix`, the public health route `/api/v1/health`), `AGENTS.md` and the README. The installer reads the prefix from the vendored skeleton instead of writing its own, so the two can't disagree again. Apps now need `@strutvane/auth` 0.2.0-next.3 or later (the first that answers under `/api/v1/auth`; with 0.2.0-next.2 the UI's sign-in calls would get 404s).
