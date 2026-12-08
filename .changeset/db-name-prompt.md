---
"create-strutvane": patch
---

The "Database name" question no longer says the database is created when it's missing. On your own database server the installer never creates it: setup checks the connection and, when the database doesn't exist yet, stops and prints the exact SQL for an administrator to run once. The prompt and its `--help` line now say so.

The vendored skeleton is updated to strutvane-skeleton eae5e15: comments now name `node strut add <name>` (the command that exists), and `theme.css` describes `--density` as a number (1 = the design's normal size), as the designs read it.
