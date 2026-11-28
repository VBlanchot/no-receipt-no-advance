<div align="center">

# ⛓️ No receipt, no advance

**Invoice factoring on Kaspa, gated by the AI's own decision receipt.**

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
![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A522.13-339933?logo=nodedotjs&logoColor=white)
[![CI](https://github.com/VBlanchot/no-receipt-no-advance/actions/workflows/ci.yml/badge.svg)](https://github.com/VBlanchot/no-receipt-no-advance/actions/workflows/ci.yml)

</div>

> 🚧 Built live at the "Build AI on Kaspa" hackathon (EPITA, 28/11/2026). This README grows with
> the code: each section appears once what it describes works.

## 📑 Table of contents

- [🎯 The pitch](#-the-pitch)
- [💎 Why Kaspa](#-why-kaspa)
- [🚀 Quick start](#-quick-start)
- [🔗 Going on-chain (testnet): the covenant proof](#-going-on-chain-testnet-the-covenant-proof)
- [🏗️ Architecture](#️-architecture)
- [🔄 Lifecycle](#-lifecycle)
- [📜 Scripts](#-scripts)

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
- 🧮 **The AI proposes, the code decides.** Rate cap, cap per invoice, human approval above a
  threshold: [`advance.ts`](src/governance/advance.ts), [`policy.ts`](src/governance/policy.ts).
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
> obeyed, and the code still pays 90 %.

## 💎 Why Kaspa

| Need                                                            | What Kaspa delivers                                                                                                                                 |
| --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| The advance can only go to the supplier, for the decided amount | The rule is a script on the coin itself, on a proof-of-work layer 1: the node refuses any other spend, even one signed by the financier             |
| An escrow that belongs to one decision                          | A pay-to-script-hash address whose script starts with a 32-byte commitment to the receipt: a receipt changed by one character gives another address |
| A decision anyone can find again                                | A 36-byte transaction payload, `AIA1` + hash, read back from a public indexer                                                                       |
| One invoice never waits for another                             | Each escrow is its own coin (UTXO) at its own address                                                                                               |

✅ **Proven on testnet-10** (kaspad 2.1.0, [`docs/proofs.md`](docs/proofs.md)): funds locked in the
covenant by
[`52102d88…`](https://api-tn10.kaspa.org/transactions/52102d8886ef067bb122d31c811fc7a6d52ba889d4daafabd5f912d0b5e91736?inputs=true&outputs=true&resolve_previous_outpoints=light),
the compliant advance accepted in
[`4fb726fb…`](https://api-tn10.kaspa.org/transactions/4fb726fb3780e878c713f49d455fa39e1b69e148e12adffe827380a6a81b32a0?inputs=true&outputs=true&resolve_previous_outpoints=light),
and the same advance **refused by the node** when sent to another address, then when one sompi
short, although the financier had signed both.

What that proof does not cover, as [ADR 0001](docs/adr/0001-covenant-vs-payload.md) and
[ADR 0002](docs/adr/0002-kaspa-ledger-on-chain.md) record:

- The proof locked a **stand-in commitment**, not a receipt: the script commits to 32 bytes and
  does not read a receipt.
- The application's Kaspa ledger, which derives the escrow from a real receipt, is tested with the
  real SDK against a node held in memory. **It has not run on testnet-10 yet.**
- The refund branch of the script never ran on chain, and the script does not bind the payload.

## 🚀 Quick start

Runs offline on a deterministic mock ledger, with frozen AI answers shown as `seed`: no key, no
network.

```bash
# Prerequisites: Node ≥ 22.13
npm install
cp .env.example .env
# In .env, set API_TOKEN to any random value (openssl rand -hex 32): the API refuses every
# request without it.
npm run dev          # → http://localhost:3000
```

- **[`/demo`](http://localhost:3000/demo)** walks one of five demo invoices through its six steps:
  invoice, AI proposal, governance, receipt, advance, repayment or expiry. The ledger, the escrow
  mode, the decision source, the research mode and the AI cost stay on screen.
- **[`/verify`](http://localhost:3000/verify)** takes the receipt downloaded at step 4 and answers
  eight checks one by one, from the recomputed hash to the payment of the supplier. It also says
  what a receipt does not prove: that the decision was right, or that the inputs were true.

⚠️ **Testnet only.** The app refuses any network that is not a Kaspa testnet. Never use a real key.

## 🔗 Going on-chain (testnet): the covenant proof

What runs on chain today is the proof of the covenant: one lock, two spends the node must refuse,
one it must accept. The application's own flow on the Kaspa ledger is not documented here until a
testnet run is recorded in [`docs/proofs.md`](docs/proofs.md).

```bash
npm run sdk:fetch                                   # pinned Kaspa WASM SDK, SHA-256 verified
node scripts/prove-covenant.mjs                     # dry run: offline, throwaway keys, nothing sent
npm run --silent keygen > ../financier.json         # a throwaway key, kept outside the repository
# Fund the address written in that file from the testnet-10 faucet, then:
node scripts/prove-covenant.mjs --submit --financier-key ../financier.json --supplier <kaspatest address>
```

The real run writes `docs/proofs.md` only if the network enforced the rule.

⚠️ **Testnet only.** A key that ever held real funds must never be given to these scripts.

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
    GOV["Governance<br/>caps · usual address · double financing · human approval"]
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
[unit tests of the mock ledger](tests/unit/financing-ledger/mock/mock-ledger.test.ts). The Kaspa
ledger differs on the last two, as
[ADR 0002](docs/adr/0002-kaspa-ledger-on-chain.md) records: the debtor pays the financier off
chain and the financier's wallet sends the supplier its balance, with no script enforcing the
split; and the expiry is refused as unsupported instead of being simulated.

## 📜 Scripts

| Command                 | Purpose                                                                       |
| ----------------------- | ----------------------------------------------------------------------------- |
| `npm run dev`           | Development server                                                            |
| `npm run build`         | Production build                                                              |
| `npm run quality`       | Quality gate: format, lint (SonarJS), types, duplication, dead code, coverage |
| `npm run quality:full`  | Quality gate plus end-to-end tests                                            |
| `npm test`              | Unit tests (Vitest)                                                           |
| `npm run test:e2e`      | End-to-end tests (Playwright)                                                 |
| `npm run sdk:fetch`     | Fetch the pinned Kaspa WASM SDK into `vendor/` (SHA-256 verified)             |
| `npm run keygen`        | Print a throwaway testnet keypair as JSON (needs `sdk:fetch` first)           |
| `npm run research:warm` | Cache the demo companies' research (official registers, then a local Vane)    |
