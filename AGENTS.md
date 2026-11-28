# no-receipt-no-advance: rules for coding agents

Invoice factoring on Kaspa. An AI (Gemini) scores the invoice, and the advance is locked at a script
address derived from the AI decision receipt: the Kaspa node only lets it leave for that supplier,
for that amount. No receipt, no advance.

Our code will be graded by review agents. They look for end-to-end tests, duplicated functions,
redundancy and needless complexity. Write every change as if it were being audited.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Commands

- `npm run dev`: the app on http://localhost:3000.
- `npm run quality`: the local Sonar-equivalent gate (Prettier, ESLint + SonarJS + Next rules,
  `tsc`, jscpd duplication, knip dead code, Vitest + coverage thresholds). Green before every commit.
- `npm run quality:full`: the same, plus the Playwright end-to-end tests.
- Git hooks (husky): lint-staged + typecheck + unit tests on commit, commitlint on the message, the
  full gate on push. **Never use `--no-verify`.**

## Target architecture

Folders appear when their first file lands, never empty in advance.

```
src/
├── domain/            Zod entities: Invoice, FinancingCase, DecisionReceipt, enums
├── financing-ledger/  Ledger interface, shared base, mock / kaspa implementations, index
│   ├── protocol.ts    Versioned payload format
│   ├── receipt.ts     Receipt building and hashing (binary commitment + JCS + salt)
│   └── mock/ kaspa/ store/ escrow/
├── agents/            Gemini: invoice reader, risk agent (versioned prompts), reason.ts, schemas.ts
├── governance/        Advance caps, human approval threshold, confirmation order
├── workflows/         invoice → decision → (approval) → advance → repayment | expiry
├── infrastructure/    Config, logs, apiHandler, request context
└── app/               Next.js: /demo, /verify, API routes (all through apiHandler, authenticated)
tests/unit  tests/integration  tests/e2e
vendor/                Kaspa WASM SDK, pinned, fetched by a script that checks its checksum
docs/adr/              One ADR per real decision (e.g. covenant vs payload fallback)
```

## Non-negotiable rules

1. **No business rule in a prompt.** Caps and ratios are computed in `governance/`; the LLM only
   proposes.
2. **No floating-point money.** Amounts are `bigint` sompi end to end.
3. **No API route without `apiHandler`.**
4. **No personal data in clear outside the database.** On chain: salted hashes only.
5. **Testnet only.** `src/infrastructure/config/env.ts` rejects any network that is not `testnet-N`.
6. **No secrets in the repo.** Keys live in `.env` (ignored); `.env.example` lists every variable
   the code reads, and only those.
7. **Never present a fallback as a covenant.** The UI always shows the active ledger and escrow mode.

## Quality rules (what the review agents check)

- **Search before you write.** Before adding a function, grep for one that already does the job.
  Reuse or extend it; never create a near-copy.
- **One responsibility per function.** ESLint enforces cognitive complexity 10, depth 3, 4
  parameters, 60 lines per function, 300 lines per file. Split the code; never raise a limit.
- **No speculative code.** No option, abstraction, parameter, export, env variable or folder "for
  later". knip fails on dead code.
- **No disabled rules.** No `eslint-disable`, `@ts-ignore`, `any` or lowered threshold. If a rule
  looks wrong for a line, stop and ask.
- **Every module has tests.** Unit tests in `tests/unit`, mirroring `src/`. Every user-visible flow
  has a Playwright test in `tests/e2e`. Coverage: 80 % lines and functions, 70 % branches.
- **Tests check behaviour,** including refusals (a non-compliant covenant spend must be rejected),
  not implementation details.
- **Comments explain why,** never what. No commented-out code, no TODO in a commit.

## Commits

- Conventional Commits: `type(scope): subject`, imperative, at most 72 characters.
  Types: `feat fix refactor test docs chore ci perf`.
  Scopes: `covenant receipt ai ledger ui api e2e ci docs deps`.
- **One logical change per commit,** with its tests in the same commit. Never mix a refactor and a
  feature.
- Never commit `.env`, keys, wallets, `coverage/`, `report/` or generated files.
- **No `Co-Authored-By` line and no AI attribution** in commit messages or pull requests.
- Do not push unless asked. `CHANGELOG.md` is generated by release-please from the commits: never
  edit it by hand.

## README

The README is our shop window for the jury. It follows this structure, in English, and grows with
the code: **a section appears only once what it describes works.**

1. `# ⛓️ ProofPay`, a one-line bold tagline starting with "No receipt, no advance", then one
   italic sentence with the core promise.
2. Centred shields.io badges, one row per group: Kaspa and AI (testnet, covenants, Gemini), frontend
   (Next.js, React, TypeScript, Tailwind, Zod), quality (Vitest, Playwright, Node, CI status).
   Versions must match `package.json`.
3. 📑 Table of contents.
4. 🎯 **The pitch**: the problem in two sentences, the product in one, then the invariants enforced
   in code (never in prompts) as a short bullet list with an emoji each. A one-line demo summary in
   a quote block.
5. 💎 **Why Kaspa**: a two-column table, "Need" and "What Kaspa delivers". Then one ✅ line stating
   what is proven on testnet, with clickable txids.
6. 🚀 **Quick start**: runs offline on the mock ledger with no key; a copy-pasteable code block;
   point to the guided demo page.
7. 🔗 **Going fully on-chain (testnet)**: keygen, `.env`, faucet, the script that writes a real
   flow; end with the ⚠️ testnet-only warning.
8. 🏗️ **Architecture**: a Mermaid diagram of the boundary between the AI layer (swappable) and the
   Kaspa layer, and one paragraph on the principle.
9. 🔄 **Lifecycle**: a Mermaid sequence diagram (supplier, AI, covenant, financer, debtor).
10. 🛡️ **Rules enforced in code**: a table rule / invariant / mechanism, each pointing to its file.
11. 📜 **Scripts**: a table command / purpose, matching `package.json` exactly.
12. 🧱 **Stack**: one line per layer (frontend, AI, on-chain, quality).
13. A closing line: the event, then the tagline again.

Style: short sentences, bold for key terms, no marketing claim that a test or txid does not back.

## Workflow skills (`.claude/skills/`)

- `/feature <description>`: the full loop (plan, tests, code, gate, self-review, commit).
- `/gate`: run the quality gate and fix root causes.
- `/commit`: one clean, atomic commit.
- `/jury-audit`: review the whole repo the way the grading agents will; writes `report/audit.md`.
