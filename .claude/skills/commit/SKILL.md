---
name: commit
description: Prepare one clean, atomic Conventional Commit after checking the staged diff.
---

# Atomic commit

1. Read `git status` and `git diff`. If there is more than one logical change, commit each one
   separately (stage by file).
2. Check what is staged: no `.env`, key, wallet, `coverage/`, `report/`, build output or stray
   debug file; no `console.log`, commented-out code or TODO.
3. The tests for the change are in the same commit.
4. Message: `type(scope): subject` (imperative, at most 72 characters, scopes in
   `commitlint.config.mjs`), a blank line,
   then a short body saying **why**. No `Co-Authored-By` line, no AI attribution.
5. Commit and let the hooks run. If one fails, fix the cause and commit again. Never
   `--no-verify`, never amend a pushed commit.
6. Do not push unless the user asked for it.
