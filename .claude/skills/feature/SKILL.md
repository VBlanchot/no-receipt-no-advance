---
name: feature
description: Implement one feature end to end with tests, the quality gate and an atomic commit. Use for any new behaviour in this repo.
---

# Feature loop

Goal: one small, tested change that survives an audit. If the request needs more than about 300
changed lines, split it, do the first slice only, and say what is left.

1. **Understand.** Restate the feature in one sentence. Place it in the target architecture
   (`CLAUDE.md`) and read the neighbouring modules.
2. **Search for reuse.** Grep `src/` for functions, types and schemas that already do part of the
   job, and list what you will reuse. A near-duplicate is a failure.
3. **Write the tests first.**
   - Unit tests in `tests/unit/<same path as src>`: behaviour, edge cases, refusals (for the
     covenant: a non-compliant spend is rejected).
   - If the feature is user-visible: a Playwright test in `tests/e2e/` for the main path.
   - Run them and check they fail for the right reason.
4. **Implement the minimum** that makes the tests pass. No option, export or abstraction that no
   test needs.
5. **Run `npm run quality`** and fix root causes (see the `gate` skill).
6. **Review your own diff** (`git diff`) as a hostile grader:
   - duplicate of an existing function? dead code? needless indirection?
   - clear names, comments that explain why?
   - business rules outside prompts, `bigint` sompi, no secret, no personal data on chain?
     Fix, then rerun the gate.
7. **Commit** with the `commit` skill.
8. Report in three lines: what changed, what the tests cover, what is left.
