---
"create-strutvane": patch
---

Several Strutvane projects on one computer in Docker mode (issue #20):

- a new project's Docker name (`COMPOSE_PROJECT_NAME` in `.env`) is its folder name plus a short code for the folder's path, so two folders called `shop` never share containers, volumes or a network; existing projects keep the name in their `.env`;
- the generated app's `strut.js` (skeleton) checks every published port at `services:up`, `npm run dev` and `npm start`, moves a taken one to a free port (saved in `.env`, printed) and never shows Docker's raw "port is already allocated"; a second `npm run dev` of the same project replaces only the dev server (no container restarts) and the old terminal says so; Docker's "What's next" hints are off; containers of another folder under the same name are refused;
- new `node strut services:destroy [--yes]`: lists and removes exactly this project's containers, volumes and network, after asking;
- the compose file mounts a named volume at every path its images declare (no anonymous volumes);
- the Ready box tells Docker users how the log viewer (`LOG_VIEWER_TOKEN`) and the inspector (a gate) open;
- the vendored skeleton also brings skeleton#16 (a half-migrated test database is rebuilt instead of failing every `npm test`).
