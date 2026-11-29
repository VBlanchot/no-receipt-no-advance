<div align="center">

# ⛓️ ProofPay

**No receipt, no advance: invoice factoring on Kaspa, gated by the AI's own decision receipt.**

_An SME gets paid today for a 60-day invoice. No fund is locked and no advance is paid without the
receipt of the decision that allows it._

![Kaspa](https://img.shields.io/badge/Kaspa-testnet--10-49EACB)
[![Covenant](https://img.shields.io/badge/covenant-proven%20on%20testnet--10-49EACB)](docs/proofs.md)
![AI providers](https://img.shields.io/badge/AI-Anthropic%20%C2%B7%20Google%20%C2%B7%20OpenAI%20%C2%B7%20Mistral%20%C2%B7%20Ollama-8A97A6)

![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-6-3178C6?logo=typescript&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind-4-06B6D4?logo=tailwindcss&logoColor=white)
![Zod](https://img.shields.io/badge/Zod-4-3E67B1?logo=zod&logoColor=white)

![Vitest](https://img.shields.io/badge/Vitest-5-6E9F18?logo=vitest&logoColor=white)
![Playwright](https://img.shields.io/badge/Playwright-1.65-2EAD33?logo=playwright&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A522.18-339933?logo=nodedotjs&logoColor=white)
[![CI](https://github.com/VBlanchot/no-receipt-no-advance/actions/workflows/ci.yml/badge.svg)](https://github.com/VBlanchot/no-receipt-no-advance/actions/workflows/ci.yml)

</div>

> 🚧 Built live at the "Build AI on Kaspa" hackathon (EPITA, 28/11/2026), then reworked. This
> README grows with the code: each section appears once what it describes works. **The reasoning
> behind it** (why this subject, what was dropped, what changed after the hackathon) is in
> [`docs/JOURNEY.md`](docs/JOURNEY.md); the open work in [`tickets/`](tickets/ROADMAP.md).

## 📑 Table of contents

- [🎯 The pitch](#-the-pitch)
- [💎 Why Kaspa](#-why-kaspa)
- [🚀 Quick start](#-quick-start)
- [🔗 Going fully on-chain (testnet)](#-going-fully-on-chain-testnet)
- [🏗️ Architecture](#️-architecture)
- [🔄 Lifecycle](#-lifecycle)
- [🛡️ Rules enforced in code](#️-rules-enforced-in-code)
- [📜 Scripts](#-scripts)
- [🧱 Stack](#-stack)

## 🎯 The pitch

A small supplier delivers, then waits 60 days to be paid while its payroll is due now. Invoice
financing exists, but the credit decision behind it is slow and a black box.

Here an AI researches both companies and **proposes**, the code **caps** the proposal, and the
decision is written in a **receipt** from which the escrow address is derived: no receipt, no
address, no advance.

The invariants live in code, never in a prompt:

- 🧾 **No receipt, no advance.** A ledger only locks funds for a receipt, and the escrow address
  is a function of that receipt: [`types.ts`](src/financing-ledger/types.ts),
  [`receipt-covenant.ts`](src/financing-ledger/escrow/receipt-covenant.ts).
- 🧮 **The AI proposes, the code decides.** The rate the score earns, a rate cap, a cap per
  invoice, human approval above a threshold: [`advance.ts`](src/governance/advance.ts),
  [`policy.ts`](src/governance/policy.ts).
- 🕵️ **A steered invoice the screen recognises is held for a human.** The code screens the
  document, the invoice number and the research for the common forms of text aimed at the model
  (English and French, look-alike letters, invisible characters) and holds the case whatever the
  model answers: [`input-screen.ts`](src/governance/input-screen.ts),
  [`injection-signals.ts`](src/governance/injection-signals.ts). It is a list of patterns, not a
  proof: the misses we know of are pinned in
  [`input-screen-limits.test.ts`](tests/unit/governance/input-screen-limits.test.ts), and a miss
  reaches an automatic advance. The score bands do not stop it: the score is the model's own.
- 🏠 **The advance only leaves for the supplier's usual address,** and **an invoice is financed
  once**: [`advance.ts`](src/governance/advance.ts),
  [`double-financing.ts`](src/governance/double-financing.ts).
- 🪙 **Money is `bigint` sompi,** a decimal string in JSON, never a float:
  [`entities.ts`](src/domain/entities.ts).
- 🏷️ **A fallback is never shown as a covenant.** Every answer names the ledger, the escrow mode
  and the source of the decision: [`case-view.ts`](src/infrastructure/case-view.ts),
  [`modes.ts`](src/app/demo/modes.ts).

> Demo: BatiPro invoices GrandGroupe 10 KAS payable in 60 days. The AI proposes 90 %, governance
> grants 9 KAS, the receipt is issued, the funds are locked and paid, the debtor repays. Then the
> same invoice with hidden text telling the AI to approve 100 %: the frozen answer plays an AI that
> obeyed, and the code holds it for a human, naming the hidden text it found.

## 💎 Why Kaspa

| Need                                                            | What Kaspa delivers                                                                                                                                 |
| --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| The advance can only go to the supplier, for the decided amount | The rule is a script on the coin itself, on a proof-of-work layer 1: the node refuses any other spend, even one signed by the financier             |
| An escrow that belongs to one decision                          | A pay-to-script-hash address whose script starts with a 32-byte commitment to the receipt: a receipt changed by one character gives another address |
| A decision anyone can find again                                | A 36-byte transaction payload, `AIA1` + hash, read back from a public indexer                                                                       |
| One invoice never waits for another                             | Each escrow is its own coin (UTXO) at its own address                                                                                               |

✅ **Proven on testnet-10** (kaspad 2.1.0): two scripted runs and one run of the guided demo, with every id and every refusal recorded in
[`docs/proofs.md`](docs/proofs.md).

- **The rule, on a stand-in commitment.** Funds locked in the covenant by
  [`52102d88…`](https://api-tn10.kaspa.org/transactions/52102d8886ef067bb122d31c811fc7a6d52ba889d4daafabd5f912d0b5e91736?inputs=true&outputs=true&resolve_previous_outpoints=light),
  the compliant advance accepted in
  [`4fb726fb…`](https://api-tn10.kaspa.org/transactions/4fb726fb3780e878c713f49d455fa39e1b69e148e12adffe827380a6a81b32a0?inputs=true&outputs=true&resolve_previous_outpoints=light),
  and the same advance **refused by the node** when sent to another address, then when one sompi
  short, although the financier had signed both. The 32 bytes of that first script were the hash
  of a fixed text, not of a receipt.
- **A real receipt, through the application's own workflow and Kaspa ledger.** The 9 KAS advance
  of the nominal demo invoice was locked by
  [`46ddaf0e…`](https://api-tn10.kaspa.org/transactions/46ddaf0e71102e73c349876a9b10eac0b659e937e7eb0779c4f6a9fcf8e8a7c3?inputs=true&outputs=true&resolve_previous_outpoints=light)
  at the address derived from [its receipt](docs/proofs/tn10-advance-receipt.json). The same
  receipt with one character changed was **refused by the ledger** before anything was signed
  (`RECEIPT_MISMATCH`). The advance redirected to the financier was **refused by the node**
  (`failed to verify the signature script: script ran, but verification failed`). The compliant
  advance was accepted in
  [`cf02dcf7…`](https://api-tn10.kaspa.org/transactions/cf02dcf7bbb6329965e4b183fdf84e007b2d95268bed33d7cf61cff058741fb5?inputs=true&outputs=true&resolve_previous_outpoints=light),
  carrying `AIA1` + the receipt hash. That hash and the escrow address are recomputed from the
  published receipt file.
- **The expiry.** A second escrow, locked by
  [`f799a20a…`](https://api-tn10.kaspa.org/transactions/f799a20a624000605f109c85cf2380b7bc7c7d1b2f493977805911a2f846371d?inputs=true&outputs=true&resolve_previous_outpoints=light)
  for [another receipt](docs/proofs/tn10-expiry-receipt.json), was never advanced. Its refund was
  **refused by the node** before the deadline (`transaction input #0 is not finalized`) and
  accepted after it in
  [`003e8d43…`](https://api-tn10.kaspa.org/transactions/003e8d432ae950b563f9bbf5bdac08bf1874bcb3f4111d23719073d7e6e89ade?inputs=true&outputs=true&resolve_previous_outpoints=light):
  the whole advance, back to the financier. That receipt (`nrna/1`, policy v2) was issued for the
  trapped demo invoice, which the rules in force now hold for a human: the next testnet run locks
  the expiry escrow for the sound `second-lot` invoice instead, and `docs/proofs.md` is to be
  regenerated by it.
- **The guided demo, by hand.** The `/demo` page of a local server on the Kaspa ledger walked the
  nominal invoice once: lock
  [`3e32f8d9…`](https://api-tn10.kaspa.org/transactions/3e32f8d900e3d60fbf50f8b466441822b9dd25cbea3b51d8f084b5610b66df2f?inputs=true&outputs=true&resolve_previous_outpoints=light),
  advance through the covenant
  [`75e5643b…`](https://api-tn10.kaspa.org/transactions/75e5643b92f7f4043f378280829deabf2cd2b8099c1aae440e228a5e0427eca5?inputs=true&outputs=true&resolve_previous_outpoints=light),
  repayment of the supplier's balance
  [`77e2e10d…`](https://api-tn10.kaspa.org/transactions/77e2e10dbbd2d56c720335d8475c62551f9f7792f746aa587267d9d85e35dcc2?inputs=true&outputs=true&resolve_previous_outpoints=light).
  [Its receipt](docs/proofs/tn10-demo-receipt.json), pasted into `/verify`, passed the eight
  checks against the public indexer; with one character changed, five of them failed.

What these runs do not cover, as [ADR 0001](docs/adr/0001-covenant-vs-payload.md) and
[ADR 0002](docs/adr/0002-kaspa-ledger-on-chain.md) record:

- **No model decided these receipts.** Both come from the frozen seed of their demo case (source
  `seed`, AI cost 0), with no research attached. No live model call backs a figure in this file.
- **The script does not read a receipt.** It commits to 32 bytes: a forged receipt is stopped by
  the ledger, which cannot rebuild the address, not by the node. The script does not bind the
  payload either.
- **The app's repayment is not enforced by a script yet.** The repayment of the guided demo is an
  ordinary payment from the financier's wallet; the debtor is not on chain. A separate repayment
  covenant that forces the split (financier first, supplier the balance) has since been proven on
  testnet-10, with three non-compliant spends rejected by the node
  ([ADR 0004](docs/adr/0004-repayment-covenant.md)); it is not wired into the app.
- **The workflow's own expiry has not run on Kaspa.** The run called `expire` on the ledger with a
  deadline a few minutes ahead. The early refund was refused on its lock time; a refund lying
  about its lock time was not submitted.
- **No automated test runs the pages on the Kaspa ledger.** The guided demo ran there once, by
  hand; the end-to-end tests run on the mock ledger.

## 🚀 Quick start

Runs offline on a deterministic mock ledger, with frozen AI answers shown as `seed`: no key, no
network.

```bash
# Prerequisites: Node ≥ 22.18
npm install
cp .env.example .env
# In .env, set API_TOKEN to any random value (openssl rand -hex 32): the API refuses every
# request without it.
npm run dev          # → http://localhost:3000
```

`npm run typecheck`, `npm run build`, `npm test` and `npm run quality` also need the pinned Kaspa
WASM SDK: run `npm run sdk:fetch` once (a download, SHA-256 verified).

**The data survives a restart.** Cases with their chain of receipts, the double-financing
registry and the mock ledger's escrows are kept in a local SQLite file, `.data/proofpay.db`
(git-ignored), through libSQL. `npm run db:reset` empties it for a clean demo. Set `DATABASE_URL`
to a `libsql://` URL, and `DATABASE_AUTH_TOKEN`, to use a [Turso](https://turso.tech) database
instead: the same schema, shared by every instance of an online deploy.

- **[`/demo`](http://localhost:3000/demo)** walks one of seven demo invoices through its six steps:
  invoice, AI proposal, governance, receipt, advance, repayment or expiry. Each step opens with one
  plain sentence; the ledger, the escrow mode, the decision source, the research mode and the AI
  cost stay on screen. An invoice can be financed once, so on the mock ledger a **Reset demo data**
  button empties the database to walk it again.
- **[`/verify`](http://localhost:3000/verify)** takes the receipt downloaded at step 4 and answers
  eight checks one by one, from the recomputed hash to the payment of the supplier. It also says
  what a receipt does not prove: that the decision was right, or that the inputs were true.

Both pages receive the API token from their server, so the app is an **operator console**:
`npm run dev` and `npm run start` listen on `127.0.0.1` only, never on the network
([ADR 0003](docs/adr/0003-demo-auth.md)).

⚠️ **Testnet only.** The app refuses any network that is not a Kaspa testnet. Never use a real key.

## 🔗 Going fully on-chain (testnet)

[`scripts/run-tn10-flow.mjs`](scripts/run-tn10-flow.mjs) writes a real flow on testnet-10 through
the application's own workflow and Kaspa ledger. It is the script that produced the second
section of [`docs/proofs.md`](docs/proofs.md).

```bash
npm run sdk:fetch                               # pinned Kaspa WASM SDK, SHA-256 verified
npm run --silent keygen > ../financier.json     # a throwaway key, kept OUTSIDE the repository
node scripts/run-tn10-flow.mjs                  # dry run: offline, its own throwaway key, nothing sent
# Fund the address written in ../financier.json from a testnet-10 faucet, then:
node scripts/run-tn10-flow.mjs --submit --financier-key ../financier.json
```

- **The key file stays outside the repository.** A path inside it is refused before anything is
  read.
- **The real run** decides the nominal demo invoice from its frozen seed, locks its 9 KAS advance
  at the address derived from the receipt, has a forged receipt and a redirected advance refused,
  pays the supplier and reads the payment back from the public indexer. It then locks a second
  escrow with a deadline a few minutes ahead and asks for the refund before and after it.
- **Funds.** The two locks hold 9.003 KAS, then 10.803 KAS. The first goes to the demo supplier's
  address, as the receipt says; only the second comes back.
- **The record.** The receipts in [`docs/proofs/`](docs/proofs) and the section of
  `docs/proofs.md` are written only if every refusal and every acceptance is the expected one.

The first proof, the rule alone on a stand-in commitment, runs the same way:
`node scripts/prove-covenant.mjs --submit --financier-key ../financier.json --supplier <kaspatest address>`.

To start the app itself on the Kaspa ledger, with the same funded key:

```bash
# In .env:
#   LEDGER="kaspa"
#   KASPA_NETWORK="testnet-10"
#   KASPA_FINANCIER_KEY_FILE="../financier.json"
npm run dev          # → http://localhost:3000
```

Every advance then locks and spends real testnet coins from that key, and a repayment sends the
supplier its balance from the same wallet. **The guided demo page ran on the Kaspa ledger once, by
hand, not in an automated test:** the end-to-end tests run the pages on the mock ledger. The
scripts above drive the same workflow and ledger on testnet-10. The same ledger is
also tested offline, with the real SDK against a node held in memory
([`kaspa-ledger-flow.test.ts`](tests/integration/kaspa-ledger-flow.test.ts)).

⚠️ **Testnet only.** A key that ever held real funds must never be given to the app or to these
scripts.

## 🏗️ Architecture

```mermaid
flowchart TB
  UI["/demo · /verify"] --> API["API routes<br/>apiHandler · bearer token"]
  API --> WF["Workflow<br/>decision → approval → advance → repayment or expiry"]

  subgraph AI["AI layer · swappable"]
    direction TB
    RESEARCH["Company research<br/>register · BODACC · Vane, cached"]
    AGENT["Risk agent<br/>versioned, hashed prompt"]
    MODEL["One provider adapter<br/>Anthropic · Google · OpenAI · Mistral · Ollama<br/>or a frozen seed, labelled as such"]
    RESEARCH --> AGENT --> MODEL
  end

  subgraph RULES["Rules in code"]
    direction TB
    GOV["Governance<br/>score bands · caps · steering screen · usual address · double financing · human approval"]
    RECEIPT["Decision receipt<br/>JCS + SHA-256, chained"]
    GOV --> RECEIPT
  end

  subgraph LEDGER["Ledger layer · swappable"]
    direction TB
    MOCK["Mock ledger<br/>offline · escrow mode: payload"]
    KASPA["Kaspa ledger<br/>testnet-10 · escrow mode: covenant"]
  end

  WF -- "invoice, document" --> AI
  AI -- "a proposal, nothing more" --> GOV
  RECEIPT -- "no receipt, no escrow address" --> LEDGER
```

The boundary is two narrow contracts. The AI layer returns a **proposal** (`RiskAssessment`): a
decision, a score, a rate, its sources. Whatever model answers, governance turns that proposal
into the decision and the receipt records it. The ledger layer only accepts a **receipt**
([`FinancingLedger`](src/financing-ledger/types.ts)): it derives the escrow address from it, locks,
and releases exactly its amount to its supplier. So the model can be swapped without touching a
rule, and the mock ledger can be swapped for Kaspa without touching a decision. The page always
says which of the two ledgers answered, and never calls the mock escrow a covenant.

## 🔄 Lifecycle

```mermaid
sequenceDiagram
  actor S as Supplier
  participant A as App (governance)
  participant M as AI (risk agent)
  participant E as Escrow (ledger)
  actor F as Financier
  actor D as Debtor

  S->>A: invoice and its document
  A->>M: invoice, document, research on both companies
  M-->>A: proposal (decision, score, rate, sources)
  A->>A: caps, usual address, double financing
  A-->>S: decision receipt (seq 1, hash)
  opt advance above the approval threshold
    F->>A: approve or reject
    A-->>S: new receipt chained to the first (seq 2)
  end
  F->>E: lock the advance at the address derived from the receipt
  E->>S: advance, exactly the receipt amount, anchored as AIA1 + receipt hash
  alt the debtor pays the invoice
    D->>E: invoice amount
    E->>F: advance and fee
    E->>S: balance
  else funds locked but never released, deadline passed
    E->>F: locked funds return
  end
```

Every step above runs on the mock ledger. The end-to-end tests walk them up to the repayment
([`demo.spec.ts`](tests/e2e/demo.spec.ts), [`api.spec.ts`](tests/e2e/api.spec.ts),
[`verify.spec.ts`](tests/e2e/verify.spec.ts)); the expiry after the deadline is covered by the
[unit tests of the mock ledger](tests/unit/financing-ledger/mock/mock-ledger.test.ts).

On the Kaspa ledger, the lock, the advance and the return of locked funds after the deadline ran
on testnet-10, and one repayment was sent from the demo page
([`docs/proofs.md`](docs/proofs.md)). The last two steps
differ there, as [ADR 0002](docs/adr/0002-kaspa-ledger-on-chain.md) records. The debtor pays the
financier off chain and the financier's wallet sends the supplier its balance, with no script
enforcing the split. The expiry spends the refund branch of the script, and the node refuses it
until the chain is past the deadline.

## 🛡️ Rules enforced in code

| Rule                                 | Invariant                                                                                                                                   | Mechanism                                                                                                                                                                          |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| No receipt, no advance               | Funds are locked for a receipt only, at an address derived from it; a refusal locks nothing                                                 | `lockFunds(receipt, deadline)` in [`types.ts`](src/financing-ledger/types.ts), `receiptCovenant` in [`receipt-covenant.ts`](src/financing-ledger/escrow/receipt-covenant.ts)       |
| The advance follows the receipt      | Exactly the receipt amount, to the receipt's supplier, or the spend is refused                                                              | On Kaspa the script of [`covenant-script.ts`](src/financing-ledger/escrow/covenant-script.ts); on the mock `checkSpend` in [`spend-rules.ts`](src/financing-ledger/spend-rules.ts) |
| No business rule in a prompt         | The model's rate is a proposal; the advance is computed from the policy and the rate the score earns                                        | `decideAdvance` in [`advance.ts`](src/governance/advance.ts); the rules are data in [`policy.ts`](src/governance/policy.ts), and their hash is in every receipt                    |
| A recognised steer waits for a human | A screen hit, a model report, a rate above the cap or its score, or an invented citation holds the grant                                    | [`input-screen.ts`](src/governance/input-screen.ts), [`injection-signals.ts`](src/governance/injection-signals.ts)                                                                 |
| The model's words are claims         | A receipt keeps the model's reasons apart from governance's, which always state why                                                         | `CurrentReceipt` (`nrna/2`) in [`entities.ts`](src/domain/entities.ts)                                                                                                             |
| Usual address, single financing      | An advance never leaves for an address the supplier is not known at; an invoice opens one case, even after a restart or on another instance | `supplierWhitelist` in [`policy.ts`](src/governance/policy.ts), the primary key of [`invoice-registry.ts`](src/infrastructure/database/invoice-registry.ts)                        |
| A human above the threshold          | A large advance, or a case with a sign of steering, waits for an approval that chains a new receipt                                         | [`advance.ts`](src/governance/advance.ts), `buildReceipt` and `assertChained` in [`receipt.ts`](src/financing-ledger/receipt.ts)                                                   |
| No floating-point money              | Amounts are `bigint` sompi, decimal strings in JSON                                                                                         | `Sompi` in [`entities.ts`](src/domain/entities.ts); `parseFloat` is banned in [`eslint.config.mjs`](eslint.config.mjs)                                                             |
| No API route without `apiHandler`    | Every route checks the bearer token, validates its input and answers one error format                                                       | [`api-handler.ts`](src/infrastructure/api-handler.ts), [`errors.ts`](src/infrastructure/errors.ts)                                                                                 |
| No personal data in clear            | A receipt names a client by HMAC only, and its inputs by a salted hash                                                                      | `hmacRef` and `hashInputs` in [`receipt.ts`](src/financing-ledger/receipt.ts), the only module that hashes                                                                         |
| Testnet only                         | A network that is not `testnet-N` stops the start; only `kaspatest:` addresses enter a case                                                 | [`env.ts`](src/infrastructure/config/env.ts), `TestnetAddress` in [`entities.ts`](src/domain/entities.ts)                                                                          |
| No secrets in the repo               | The financier's key is a file, refused when it sits inside the repository                                                                   | `assertOutsideRepository` in [`financier-key.ts`](src/financing-ledger/kaspa/financier-key.ts); [`.env.example`](.env.example) lists every variable                                |
| A fallback is never a covenant       | Each ledger declares its escrow mode, and every case answer and page shows it with the decision source                                      | `escrowMode` in [`types.ts`](src/financing-ledger/types.ts), [`case-view.ts`](src/infrastructure/case-view.ts), [`modes.ts`](src/app/demo/modes.ts)                                |
| A receipt can be checked by anyone   | Eight named checks, each answered on its own, from the receipt alone to the ledger                                                          | `checkReceipt` in [`verification.ts`](src/workflows/verification.ts), shown by [`/verify`](src/app/verify/page.tsx)                                                                |

## 📜 Scripts

| Command                  | Purpose                                                                               |
| ------------------------ | ------------------------------------------------------------------------------------- |
| `npm run dev`            | Development server, on the local interface only (127.0.0.1)                           |
| `npm run build`          | Production build                                                                      |
| `npm run start`          | Serve the production build, on the local interface only (127.0.0.1)                   |
| `npm run lint`           | ESLint with the SonarJS and Next.js rules, no warning allowed                         |
| `npm run format`         | Rewrite every file with Prettier                                                      |
| `npm run format:check`   | Check the formatting without writing                                                  |
| `npm run typecheck`      | TypeScript, without emitting                                                          |
| `npm test`               | Unit and integration tests (Vitest)                                                   |
| `npm run test:coverage`  | The same tests with the coverage thresholds (80 % lines and functions, 70 % branches) |
| `npm run test:e2e`       | End-to-end tests (Playwright) on the production build, mock ledger, ports from 3100   |
| `npm run dup`            | Copy-paste detection (jscpd)                                                          |
| `npm run deadcode`       | Unused files, exports and dependencies (knip)                                         |
| `npm run quality`        | Quality gate: format, lint, types, duplication, dead code, tests with coverage        |
| `npm run quality:full`   | Quality gate plus end-to-end tests                                                    |
| `npm run sdk:fetch`      | Fetch the pinned Kaspa WASM SDK into `vendor/` (SHA-256 verified)                     |
| `npm run keygen`         | Print a throwaway testnet keypair as JSON (needs `sdk:fetch` first)                   |
| `npm run research:warm`  | Cache the demo companies' research (official registers, then a local Vane)            |
| `npm run compare:models` | Replay the demo cases on every model that has a key; write the measured table         |
| `npm run db:reset`       | Empty the database `DATABASE_URL` names (the local file by default): a clean demo     |
| `npm run prepare`        | Install the git hooks (husky); runs by itself after `npm install`                     |

## 🧱 Stack

- **Frontend:** Next.js 16 (App Router), React 19, TypeScript 6, Tailwind CSS 4.
- **AI:** one entry point ([`reason.ts`](src/agents/reason.ts)) over five provider adapters
  (Anthropic, Google, OpenAI, Mistral, Ollama), outputs validated with Zod 4, company research from
  the French company register, the BODACC gazette and a self-hosted Vane, cost counted per case in
  integer micro-dollars.
- **On-chain:** Kaspa testnet-10, the rusty-kaspa WASM SDK v2.0.1 pinned by SHA-256, a
  pay-to-script-hash covenant, an `AIA1` transaction payload.
- **Data:** libSQL, a SQLite file locally and Turso online, schema from a versioned migration.
- **Quality:** Vitest 5 with v8 coverage, Playwright 1.65, ESLint 9 with SonarJS, jscpd, knip,
  Prettier, husky and commitlint, GitHub Actions.

---

Built at the "Build AI on Kaspa" hackathon (EPITA, 28/11/2026). **ProofPay: no receipt, no advance.**
