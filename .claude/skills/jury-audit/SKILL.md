---
name: jury-audit
description: Review the whole repository the way the hackathon grading agents will, and write report/audit.md with ranked findings.
---

# Jury audit

Act as the Kaspa review agent grading this repo. Be hostile and precise. Do not fix anything during
the audit: list the findings, then ask the user which ones to fix.

1. **Run the tools:** `npm run quality:full`, then read `report/jscpd/jscpd-report.md` and the
   coverage summary.
2. **Duplication beyond jscpd:** functions with different code but the same purpose, two schemas
   for one entity, two clients for one API, helpers re-implemented in several modules.
3. **Needless complexity:** an abstraction with a single implementation and no test double,
   pass-through layers, unused options, config nobody reads, premature generic code.
4. **Tests:** at least one Playwright e2e per user flow (invoice → decision → advance, refused
   advance, verify page)? Do the unit tests check behaviour and refusals, or only restate the code?
   Is the covenant's rejection of a non-compliant spend tested?
5. **Kaspa usage** (what the jury weighs most): does the covenant really enforce destination and
   amount on chain, or is it a signature in disguise? Is every README claim backed by a txid or a
   test?
6. **Consistency:** README and docs match the code; every `package.json` script works; no dead
   route; `.env.example` is complete.
7. **Security:** secrets, personal data on chain, unauthenticated routes, testnet guard.
8. Write `report/audit.md`: findings ranked blocking / important / minor, each with `file:line`,
   why a grader would penalise it, and the fix. End with a 0–10 score per axis: tests,
   duplication, complexity, Kaspa usage, docs.
