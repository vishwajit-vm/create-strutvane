---
"create-strutvane": patch
---

Generated apps install new Strutvane releases at once. Their `.npmrc` keeps third-party versions waiting a day (`min-release-age=1`) but only exempted `@strutvane/*`, so `strutvane` and `create-strutvane` (no scope) were held back a day after every release; both are now exempt by exact name. `prefer-online=true` makes every install re-check the registry instead of trusting cached package metadata, so `npm i <package>` gets the version that is `latest` right now.
