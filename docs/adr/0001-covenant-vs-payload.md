# ADR 0001: the advance is held by a covenant, not by a payload convention

- **Status:** accepted on 2026-11-28. This is the **go** of the go / no-go. Extended the same day,
  once a flow bound to a real receipt had run.
- **Evidence:** [`docs/proofs.md`](../proofs.md). Its first section is written by
  `scripts/prove-covenant.mjs`, its second by `scripts/run-tn10-flow.mjs`, each from a real
  testnet-10 run.

## Context

The product promises that an advance leaves the financier's funds only as the decision receipt
says: this amount, to this supplier. There were two ways to hold the funds.

- **Covenant.** The funds sit at a script address and the Kaspa node itself refuses any spend that
  breaks the rule.
- **Payload.** The funds stay in an ordinary wallet; our application pays, and writes the receipt
  hash in the transaction payload. The rule is then enforced by our code only.

Rule 7 forbids presenting the second as the first, so the choice had to rest on a proof.

## Decision

The escrow mode is **`covenant`**.

The escrow is a pay-to-script-hash address. Its redeem script
(`src/financing-ledger/escrow/covenant-script.ts`) starts with the 32-byte receipt commitment, then
allows two spends: the advance (financier's signature, exactly one output, paying exactly the
amount to the supplier) and the refund to the financier after a deadline. It is built with the raw
`ScriptBuilder` of the Kaspa WASM SDK v2.0.1 and spent by a version 0 transaction
(`src/financing-ledger/escrow/covenant-spend.ts`), which also carries the anchor payload
`AIA1` + commitment.

As covenants go, this one is stateless: a pay-to-script-hash script that reads the outputs of the
spending transaction with the KIP-10 introspection opcodes. The script holds no state and commits
to 32 bytes.

## What is proven on chain

On testnet-10, against kaspad 2.1.0, with one locked output and three spends signed by the same
financier key:

| Spend                                       | Node's answer                                                                                  |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| The advance, to the financier's own address | refused: `failed to verify the signature script: script ran, but verification failed`          |
| One sompi less, to the supplier             | refused: `failed to verify the signature script: false stack entry at end of script execution` |
| The advance, to the supplier                | accepted: `4fb726fb3780e878c713f49d455fa39e1b69e148e12adffe827380a6a81b32a0`                   |

- The lock is `52102d8886ef067bb122d31c811fc7a6d52ba889d4daafabd5f912d0b5e91736`.
- The accepted spend was read back from `api-tn10.kaspa.org`: one output, the amount, the supplier,
  and the payload `AIA1` + commitment.
- The three spends differ by the destination or by one sompi only: the refusals
  come from the script. The script verifies a signature and the node still refuses: **even the
  financier cannot redirect the advance.**
- A script using the KIP-10 opcodes `OpTxOutputSpk`, `OpTxOutputAmount` and `OpTxOutputCount` is
  relayed and mined in a version 0 transaction.

### With a real receipt, and the refund branch

The second run used receipts built by the application's workflow and went through `KaspaLedger`
(second section of `docs/proofs.md`, same node version). The receipts are published in
`docs/proofs/`.

| Step                                                            | Answer                                                                                            |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Advance of 9 KAS locked at the address derived from the receipt | lock `46ddaf0e71102e73c349876a9b10eac0b659e937e7eb0779c4f6a9fcf8e8a7c3`                           |
| The same receipt with one character changed                     | refused by the ledger before any submission: `RECEIPT_MISMATCH`                                   |
| The advance, to the financier's own address                     | refused by the node: `failed to verify the signature script: script ran, but verification failed` |
| The advance, to the supplier                                    | accepted: `cf02dcf7bbb6329965e4b183fdf84e007b2d95268bed33d7cf61cff058741fb5`                      |
| A second escrow of 10.8 KAS, refund asked before its deadline   | refused by the node: `transaction input #0 is not finalized`                                      |
| The same refund once the chain was past the deadline            | accepted: `003e8d432ae950b563f9bbf5bdac08bf1874bcb3f4111d23719073d7e6e89ade`                      |

- The accepted advance carries `AIA1` + the receipt hash and spends from the escrow address. Both
  were recomputed from the published receipt, the financier's address and the deadline.
- The accepted refund has one output, the whole advance, to the financier, and no payload. Its
  lock is `f799a20a624000605f109c85cf2380b7bc7c7d1b2f493977805911a2f846371d`.

## What is not proven

- **Two clauses of the script were not attacked on chain.** A spend without the financier's
  signature and a spend with a second output were not submitted. They are in the script and its
  bytes are unit-tested; no node has refused them for us yet.
- **The early refund was refused on its lock time, not by the script.** The node holds back a
  transaction whose lock time the chain has not passed, so `OpCheckLockTimeVerify` never ran on a
  refund that lied about its lock time: that spend was not submitted.
- **The script does not read a receipt.** It commits to 32 bytes. That these bytes are the
  commitment of a valid receipt is checked by the application: a forged receipt is stopped by the
  ledger, which cannot rebuild the address, not by the node. The receipts of the second run were
  decided by the frozen seed of the demo, not by a model.
- **The payload is not bound by the script.** A compliant spend with another payload would be
  accepted. The network enforces the destination, the amount and the address derived from the
  commitment; the anchor in the payload is our convention.
- **Out of scope:** the receipt chain held in covenant state, the repayment split enforced by
  script, the debtor's signature. They belong to the roadmap, not to the claims.
- One public node, one network, one day. Mainnet is refused by the code.

## Why this mode

- It is the product: "no receipt, no advance" enforced by the network is the claim the jury can
  check with a txid.
- Silverscript would express the same rule, but its compiler is a Rust binary with no Windows build
  in v1.0.2 and no JavaScript toolchain. Raw opcodes give the same bytes with the SDK we already
  pin.
- The payload mode stays the documented fallback if testnet-10 is unreachable. It is then shown as
  `payload`, never as a covenant.

## Consequences

- The Kaspa ledger locks **the advance plus 300 000 sompi** and nothing more. The script fixes the
  single output, so whatever exceeds the advance is the miner fee.
- The advance needs the financier's signature. A supplier cannot claim it alone; if the financier
  never signs, the funds wait for the deadline.
- The README, the UI and the pitch may say: destination and amount are enforced by the testnet-10
  node, on an escrow whose address is derived from a real decision receipt, and funds never
  advanced go back to the financier only after the deadline, with the txids above. They may not
  say more than the previous section allows.
