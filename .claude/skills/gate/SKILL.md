---
name: gate
description: Run the local Sonar-equivalent quality gate and fix every failure at its root cause.
---

# Quality gate

1. Run `npm run quality` (or `npm run quality:full` once the app and e2e tests exist).
2. Fix each failure at its cause:
   - **Prettier:** `npm run format`.
   - **Complexity** (`sonarjs/cognitive-complexity`, `complexity`, `max-depth`,
     `max-lines-per-function`): extract well-named functions, return early, replace branching with
     lookup tables. Do not cut a function into meaningless pieces.
   - **`sonarjs/no-identical-functions` or a jscpd clone:** merge into one function in the most
     natural module and update every caller.
   - **`sonarjs/no-duplicate-string`:** a named constant.
   - **knip** (unused file, export or dependency): delete it.
   - **Types:** fix them; never `any`, `as unknown as` or `@ts-ignore`.
   - **Coverage below threshold:** add behaviour tests for the uncovered branches.
3. Forbidden: `--no-verify`, `eslint-disable`, editing the thresholds in `eslint.config.mjs`,
   `.jscpd.json` or `vitest.config.ts`, deleting a failing test. If a fix seems impossible without
   one of these, stop and ask the user.
4. Rerun until green, then report the summary (clones found, coverage).
