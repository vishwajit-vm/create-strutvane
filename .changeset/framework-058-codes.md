---
"create-strutvane": patch
---

Setup reads framework 0.5.8's own codes for a database that can't be reached (`database_unreachable`) and a refused login (`database_login_failed`) before the driver's words, so PostgreSQL `28000` and MySQL/MariaDB errno 1698 are now named as a refused login, and an unreachable server or an unopenable SQLite file is no longer shown as an unexplained failure. The messages name the `.env` keys the framework gave (`data.keys`), and a GRANT now says whose login it is for (`data.grantsFor`: the app's own login or the migrations' login). Older frameworks are still read as before (issue #28).
