# ADR 0001: the advance is held by a covenant, not by a payload convention

- **Status:** accepted on 2026-11-28. This is the **go** of the go / no-go.
- **Evidence:** [`docs/proofs.md`](../proofs.md), written by `scripts/prove-covenant.mjs` from a
  real testnet-10 run.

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

## What is not proven

- **The other clauses of the script were not attacked on chain.** A spend without the financier's
  signature, a spend with a second output and a refund before the deadline were not submitted. They
  are in the script and its bytes are unit-tested; no node has refused them for us yet.
- **The refund branch never ran on chain.** Neither its refusal before the deadline nor its
  acceptance after it.
- **The script does not read a receipt.** It commits to 32 bytes. That these bytes are the
  commitment of a valid receipt is checked by the application. The proof used a stand-in
  commitment (the SHA-256 of a dated text), not a receipt.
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
  node, with the txids above. They may not say more than the previous section allows.
