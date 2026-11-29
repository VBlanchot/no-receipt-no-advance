# Journey: how ProofPay was thought through

This file is for a reader who wants the reasoning, not only the code: why this subject, what was
weighed and dropped, what the hackathon taught, and what changed after it. The technical decisions
themselves live in [`docs/adr/`](adr/), the open work in [`tickets/`](../tickets/).

## 1. The brief

"Build AI on Kaspa", a one-day hackathon at EPITA (28 November 2026): a project that combines AI
and the Kaspa blockchain, applied to finance. Judged on technical understanding (30), Kaspa
relevance (20), usefulness (20), no AI slop (10), progress (10) and pitch (10).

## 2. Choosing the subject

Several ideas were scored before the event. What decided it was one question: **does Kaspa do
something here that a database could not?**

| Idea                                       | Verdict  | Why                                                                                                                                                        |
| ------------------------------------------ | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Invoice paid under an AI guard-rail        | Fallback | Most feasible, but not new: guarded payments exist, and the covenant would not be ours                                                                     |
| AI decision receipts for banks             | Merged   | Alone, Kaspa only anchors a hash. Kept as the core of the chosen project                                                                                   |
| Proof of reserves of a stablecoin          | Dropped  | A ratio does the job: the AI is accessory                                                                                                                  |
| Loans between SMEs                         | Dropped  | A plain loan on chain cannot force repayment and has no collateral                                                                                         |
| Buy now, pay later                         | Dropped  | It helps a consumer who buys; factoring helps a company that sells. Consumer credit is also a high-risk AI use and a taken market                          |
| **Invoice factoring, gated by a covenant** | **Kept** | The covenant constrains money (not only reads or anchors), the AI makes the credit decision, and there is a real customer: SMEs waiting 60 days to be paid |

The story used throughout: **BatiPro**, a construction SME, delivers to **GrandGroupe**, which
pays at 60 days. BatiPro gets 90 % today; at the due date GrandGroupe pays, the financier is repaid
and BatiPro gets the balance.

The rule that came out of it: **"No receipt, no advance."** The advance is locked at an address
derived from the AI decision receipt, so without that exact receipt there is nothing to pay from,
and the network itself refuses any other amount or recipient.

## 3. Holes found before writing code

A critical review of the design, before the event, changed it in three ways:

- **The debtor pays the covenant,** not the financier off chain: otherwise the covenant has no
  role at repayment.
- **The receipt is committed in binary** (its hash inside the script), not in a payload anyone
  can write next to it.
- **Controls borrowed from the fallback idea:** a deterministic invoice id against double
  financing, and the supplier's usual address against a fake-supplier fraud.

Known limits were written down rather than hidden: factoring is a regulated activity in France
(the product is a tool for licensed factors, not a factor); KAS is volatile and a euro stablecoin
does not exist on Kaspa; the covenant tooling is new and not audited.

## 4. The go / no-go

Everything rested on one claim nobody had checked in practice: that **the chain**, not a server,
refuses a non-compliant payment. It was tested first, on testnet-10, before building around it
(`scripts/prove-covenant.mjs`, [`docs/proofs.md`](proofs.md)): a spend to the wrong address and a
spend one sompi short were rejected by the node, the compliant one was accepted. Go.

## 5. Hackathon day

Built in the day: the AI risk agent (several providers, versioned prompt, public registries), the
governance in code, the receipt chain, the covenant escrow on testnet, a guided demo and a
verification page. The project did not reach the final. In hindsight the demo read as a debugging
trace for a jury: correct, but hard to follow for anyone who did not already know the mechanism,
and Kaspa was barely visible on screen.

## 6. After the hackathon: fixing, not pivoting

The decision was to keep the concept and the technology, fix what was wrong and make it readable.

- **A real bug: prompt injection still won.** The demo invoice with hidden instructions got the
  same maximum advance as a sound one, with no human in the way; the "cap" was the normal ceiling,
  not a defence. Fixed with a deterministic screen of every untrusted text, signals that hold the
  case for a human, a rate derived from the score, and receipts that keep the model's claims apart
  from the code's reasons. An independent review found French and Unicode bypasses; they were
  fixed, and the ones that still pass are pinned by tests and stated in the README. See
  [ticket 001](../tickets/001-prompt-injection-gets-a-grant.md).
- **The repayment, on chain.** A second covenant now forces the split when the debtor pays:
  financier first, supplier the balance, rejected otherwise. Proven on testnet-10
  ([ADR 0004](adr/0004-repayment-covenant.md)); wiring it into the app is the next step.
- **State that survives a restart** (libSQL), so the double-financing registry means something.
- **Readability:** each demo step now opens with one plain sentence read from the case, without
  removing the detail under it ([ticket 002](../tickets/002-redesign-front-around-user-journeys.md)).
- **A question from the jury:** how does the AI score a company from its finances? Honest answer:
  it reads no figure yet. The plan is public accounts (INPI) and the BODACC, ratios computed in
  code, and a backtest published with its mistakes ([ticket 003](../tickets/003-scoring-from-public-accounts.md)).

## 7. Alternatives considered, and why Kaspa stays

A fair question is whether factoring in France needs a blockchain at all. Mostly, it does not:
the e-invoicing reform gives every invoice a lifecycle status (including "approved by the
debtor"), SEPA Instant settles in seconds, and an escrow account at a licensed bank enforces rules
by contract. Bank consortia that put trade finance on a blockchain closed for lack of adoption,
not for lack of technology.

What a covenant adds is narrower and real: **an escrow that no party, not even the operator, can
bend**, checked by every node. ProofPay keeps Kaspa because that guarantee is the point of the
project, and says plainly where a conventional stack would do as well.

## 8. Where it stands

See [`tickets/ROADMAP.md`](../tickets/ROADMAP.md) for the status of each step.
