---
'create-strutvane': patch
---

Teams apps: `config/tenancy.ts` is written with bare keys (`enabled: true`, `column: 'tenant_id'`), the skeleton template's own form, instead of JSON (`"enabled": true`). Add-on installers read the file as text, and the ones released before framework 0.6 only recognised the bare form. With the JSON form, eight add-ons treated tenancy as off and wrote tables without the tenant column, which the ORM then refused at runtime (skeleton#29, framework#151). The file still loads as the same plain object.
