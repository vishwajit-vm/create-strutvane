---
"create-strutvane": patch
---

New apps come from strutvane-skeleton `ad1fe26` (its integrated 0.2 template), pinned to the full commit. What that brings: the role map in `config/auth.ts` states every role's scope; `.env.example` lists every framework key with a comment and a commented extra-connection example; the sample-user seeder can run again (fixed emails, an existing user is skipped, so `node strut db:seed` twice no longer stops at the unique email); `bootstrap/providers.ts` registers `@strutvane/auth/provider` in apps with sign-in; `.gitattributes` keeps line endings stable; `storage/app/private`; and an `.npmrc` that lets `strutvane` and `create-strutvane` install the moment they are released and re-checks the registry on every install (`prefer-online=true`).
