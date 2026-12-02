---
'create-strutvane': patch
---

New apps serve their API under `/api`, exactly like Laravel (decision of 2026-12-02; it replaces the `/api/v1` of 2026-11-30). The vendored skeleton says `apiPrefix: '/api'`, and the installer's own files follow it: `config/api.ts` (`prefix: '/api'`, the public route `/api/health`), `AGENTS.md` and the README. `config/api.ts` also says `version: ''`, so `@strutvane/auth` (every release from 0.2.0-next.3) answers at `/api/auth`, where the UI calls it, and never adds `/v1` on its own.
