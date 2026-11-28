# ADR 0002: what the Kaspa ledger writes on chain

- **Status:** accepted on 2026-11-28. It refines [ADR 0001](0001-covenant-vs-payload.md), which
  chose the covenant.
- **Code:** `src/financing-ledger/kaspa/kaspa-ledger.ts` and
  `src/financing-ledger/escrow/receipt-covenant.ts`.

## Context

`FinancingLedger` has five operations and the covenant script of ADR 0001 has two branches. This
record says what each operation really does on testnet-10, and what it does not do, so that nobody
has to guess from the code. Rule 7 applies to every line: nothing is presented as enforced by the
chain unless it is.

## Decisions

### 1. The escrow address is a function of the receipt

`receiptCovenant(sdk, receipt, { financierAddress, deadline, network })` is the only derivation.
The supplier and the amount are read from the receipt, and every other byte of it enters the
script through the 32-byte commitment. The ledger uses it to lock and to spend; `/verify` uses the
same function to rebuild the address from a receipt. The escrow is returned with mode `covenant`
because the funds are sent to that script address and nowhere else.

### 2. The payload carries the receipt hash, not the commitment

The advance carries `AIA1` + `receiptHash(receipt)`.

- The commitment is already on chain: it is in the script the advance reveals. Writing it again
  would add nothing.
- The receipt hash is what anyone recomputes from the receipt alone, with SHA-256 and JCS, without
  the Kaspa SDK. The mock ledger writes the same 32 bytes, so `Anchor.receiptHash` means one thing.
- A verifier then has two independent checks: the payload equals the receipt hash, and the funds
  were spent from the address rebuilt from the receipt (`Anchor.issuerAddress`).

The script does not check the payload (ADR 0001): the hash in it is our convention, the address is
the network's guarantee.

### 3. The deadline is converted to a DAA score at a nominal rate

The refund branch compares a DAA score, the chain's own clock. The contract gives a UTC instant.
The conversion has to be a pure function of the instant, otherwise the address could not be
rebuilt later from the receipt and the deadline. It counts ten per second, the design rate of
testnet-10, from one point read on chain: score 635 294 034 at 2026-11-28T11:26:13Z, the run of
`docs/proofs.md`.

- **Cost: precision.** Twenty minutes later the score was 635 306 142, which is 10.17 per second.
  At that pace a deadline sixty days away opens about one day early. The refund opens around the
  deadline, not at it. Later the same day the chain was about ten seconds behind the
  conversion instead: the refund refused at score 635 335 547 was submitted near 12:35:35Z, which
  converts to 635 335 654. The gap moves both ways.
- **Only testnet-10.** Another network has another score for the same instant, so it is refused
  instead of being given a wrong date. A reset of testnet-10 would need a new reference point.
- **Alternative not taken:** a lock time in milliseconds, which Kaspa also accepts, is exact and
  needs no reference point. It changes the script proven in ADR 0001, so it needs a new proof
  first.

### 4. A lock is the advance plus 300 000 sompi

The script fixes the single output of the advance, so the fee of that spend is what the coin holds
above it. `Escrow.amount` is the advance; the coin holds the margin on top.

### 5. Repayment is an ordinary payment by the financier

The debtor has no key in this version: it pays the financier off chain, as it pays any factor.
`repay` sends the supplier its balance from the financier's wallet. The financier's part does not
move. No script enforces the split, and the transaction carries no `AIA1` payload: the call is
given no receipt, and an anchor of anything else would read back as a receipt hash.

### 6. Expiry spends the refund branch, and the node keeps the clock

A pay-to-script-hash coin is spent by revealing its script, and the script embeds the receipt
commitment. So the contract is `expire(escrow, receipt)`, as for the advance: the ledger rebuilds
the script from the receipt and refuses a receipt that gives another address (`RECEIPT_MISMATCH`)
before it asks the node anything.

`buildRefundSpend` then builds one transaction: the escrow coin as only input, one output of the
advance to the financier, no payload, and the financier's signature followed by `OpFalse`.

- **Lock time.** `tx.lockTime` is the DAA score written in the script, set before signing.
  `OpCheckLockTimeVerify` fails if the script's deadline is above it, and a node holds a
  transaction back until its DAA score is past the lock time. The input keeps the sequence the SDK
  gives it (0): the maximum would waive the lock, and the opcode refuses it.
- **The ledger does not read the clock.** Submitted early, the refund is refused by the node, and
  the ledger hands that refusal over as it is (`KaspaClientError`, code `REJECTED`). On testnet-10
  the node's words were `transaction input #0 is not finalized`. The workflow checks the calendar
  deadline first; decision 3 says why the two clocks can differ by a day.
- **Fee.** The refund returns the advance; the 300 000 sompi locked above it are the fee, as for
  the advance. For the refund of the test case the SDK works out a minimum of 185 700.
- **No anchor.** A refund carries no `AIA1` payload: `readAnchor` finds no receipt in it.

### 7. An anchor is only what the indexer shows as accepted

`readAnchor` answers from `api-tn10.kaspa.org`, not from our own node. It returns null unless the
transaction is accepted, carries one `AIA1` payload, and the indexer says whose funds it spent.

## What ran on testnet-10

`scripts/run-tn10-flow.mjs` ran this ledger on testnet-10 with the application's own client
(`connectKaspa`) and workflow, on two receipts built from demo cases. The second section of
[`docs/proofs.md`](../proofs.md) holds every id and every refusal; the receipts are in
`docs/proofs/`.

- **`lockFunds`, `releaseAdvance`, `readAnchor`:** lock
  `46ddaf0e71102e73c349876a9b10eac0b659e937e7eb0779c4f6a9fcf8e8a7c3`, advance
  `cf02dcf7bbb6329965e4b183fdf84e007b2d95268bed33d7cf61cff058741fb5`, through
  `FinancingWorkflow.advance`. The anchor read back carries the receipt hash and names the escrow
  as the address spent, and both are recomputed from the published receipt (decisions 1, 2, 7).
- **`RECEIPT_MISMATCH`:** the same receipt with one character changed was refused before anything
  was submitted.
- **`expire`:** on a second escrow, lock
  `f799a20a624000605f109c85cf2380b7bc7c7d1b2f493977805911a2f846371d`, the refund was refused by
  the node at DAA score 635 335 547, before the deadline 635 337 354, and accepted at
  635 337 361: `003e8d432ae950b563f9bbf5bdac08bf1874bcb3f4111d23719073d7e6e89ade` (decision 6).

## What is not proven

- **`repay` has not run on testnet-10.** It is an ordinary payment built like the lock, which
  ran; its tests use the real SDK and a node held in memory.
- **The workflow's own expiry has not run on testnet-10.** The run called `expire` on the ledger
  with a deadline a few minutes ahead. `FinancingWorkflow.expire` first waits for the end of the
  invoice's due date, which no proof can wait for.
- **Locking twice.** If the answer to a lock is lost, a second call locks a second coin at the
  same address. The first one waits for the deadline.
- **No model decided these receipts.** Both come from the frozen seed of their demo case (source
  `seed`), with no research attached.

## Consequences

- A case on Kaspa reaches `EXPIRED` when a node accepts its refund: locked funds that were never
  advanced go back to the financier once the chain is past the deadline.
- The financier's wallet must hold the advance and the fee margin, and later the supplier's
  balance: on testnet it also plays the debtor's payment.
- The README, the UI and the pitch may say that the escrow address commits to the receipt, that
  the advance carries the receipt hash, and that the expiry is proven on testnet-10: the node
  refused the refund before the deadline and accepted it after, with the txids above. They may
  not say that the split is enforced by the chain.
