# ADR 0004: the repayment split is enforced by a covenant

- **Status:** accepted on 2026-11-28. This is the **go** of roadmap step 2
  (`spike/covenant-repayment`). Wiring it into the ledger and the debtor page is step 5.
- **Evidence:** the section "Repayment covenant proof on testnet-10" of
  [`docs/proofs.md`](../proofs.md), written by `scripts/prove-repayment.mjs` from a real run.
- **Code:** `src/financing-ledger/escrow/repayment-script.ts` (the script),
  `buildRepaymentSpend` in `src/financing-ledger/escrow/covenant-spend.ts` (the spend).

## Context

Today the debtor pays off chain, and the financier's wallet sends the supplier its balance
(`KaspaLedger.repay`). Governance computes the split (`splitRepayment`: the advance and a 2 % fee
on the invoice to the financier, the rest to the supplier), but nothing on chain enforces it: the
supplier has to trust the financier for its balance. The question was whether a script can hold
the debtor's payment and let it leave only as that split.

## Decision

The debtor pays the invoice to a pay-to-script-hash address whose redeem script is:

```text
<commitment> OpDrop                                      32 bytes: the address is the case's own
OpTxInputCount 1 OpNumEqualVerify                        one input
OpTxOutputCount 2 OpNumEqualVerify                       two outputs, nothing else
0 OpTxOutputSpk <financier scriptPublicKey> OpEqualVerify
0 OpTxOutputAmount <advance + fee> OpNumEqualVerify      the financier's share, exactly
1 OpTxOutputSpk <supplier scriptPublicKey> OpEqualVerify
1 OpTxOutputAmount
  0 OpTxInputAmount <advance + fee + miner fee> OpSub
OpNumEqual                                               the supplier gets the rest, less the fee
```

- **The balance is computed by the script.** `OpTxInputAmount` reads what the lock holds, `OpSub`
  takes off the financier's share and a miner fee written in the script. The debtor pays the
  invoice amount and nothing more; the fee is carried by the supplier's balance, as a bank fee
  would be. An overpayment goes to the supplier, never to a miner.
- **The miner fee is a term of the script** (0.01 KAS in the proof). A two-output spend of 10 KAS
  needed about 0.006 KAS on testnet-10 (100 sompi per gram of mass, storage mass dominating). A
  third party cannot raise the fee to eat the balance, and nobody has to add an input to pay it.
- **No signature: anyone can trigger the spend.** Every byte that moves money is fixed by the
  script, so whoever submits it (debtor, supplier, financier, our server, a stranger) can only pay
  the split. A signature would only give its holder the power to refuse: the financier could sit
  on the supplier's balance. Griefing was considered:
  - adding an input or an output is refused (the counts are fixed);
  - spending two locks of the same terms with one pair of outputs is refused (one input), so a
    second payment cannot be swallowed by the miner;
  - the fee cannot be raised; a huge payload only makes a transaction nobody relays;
  - a far lock time only makes a transaction no node accepts yet;
  - what remains free is the payload, the lock time and the sequence, hence **the txid**: the
    workflow must watch the lock being spent and check the outputs, never wait for "its" txid.
- `OpSub` and the amount opcodes work on signed 64-bit numbers with checked arithmetic
  (rusty-kaspa `crypto/txscript`: `checked_sub`, numbers decoded on at most 8 bytes,
  `pop_items` returns the deepest item first, so `a b OpSub` is `a - b`). The builder refuses any
  amount, and the sum of share and fee, outside 1..2^63-1.

## What is proven on chain

On testnet-10, against kaspad 2.1.0: an invoice of 10 KAS, an advance of 8 KAS, a fee of 0.2 KAS,
so 8.2 KAS owed to the financier and 1.79 KAS to the supplier after a 0.01 KAS miner fee. The
financier's wallet played the debtor. No spend was signed.

| Spend                                                    | Node's answer                                                                                  |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Lock: 10 KAS paid to the covenant                        | `9426076a549b3faa34a6fd65477e07fe7e622a5d4bb0267a1cb325f502c0f47c`                             |
| Financier short by one sompi, given to the supplier      | refused: `failed to verify the signature script: script ran, but verification failed`          |
| Supplier short by one sompi, given to the miner          | refused: `failed to verify the signature script: false stack entry at end of script execution` |
| Right amounts, the balance sent to the financier instead | refused: `failed to verify the signature script: script ran, but verification failed`          |
| The split                                                | accepted: `8de4d490b7bf8528079a680eaf469b0dc6f47d0124d6d7798493b16290c6ca90`                   |

- The accepted split was read back from `api-tn10.kaspa.org`: it spends the lock and has two
  outputs, 820 000 000 sompi to the financier and 179 000 000 sompi to the supplier.
- The three refusals differ from the split by one sompi or one address. The second one is the
  `OpSub` line speaking: the financier's output was right, the balance one sompi short.
- `OpTxInputCount`, `OpTxInputAmount` and `OpSub` are relayed and mined in a version 0
  transaction, alongside the output opcodes already proven by ADR 0001.

## What is not proven, and the limits

- **The count clauses were not attacked on chain.** A spend with a third output or a second input
  was not submitted. Both clauses are in the script and its bytes are unit-tested.
- **An underpayment locks the funds for good.** Below the financier's share plus the fee, no
  output can match a negative balance, and the script has no other branch. The debtor's page must
  pay the invoice amount, built by our code, never typed by the debtor. A refund branch (a deadline
  after which the debtor or the financier takes the funds back) is possible with
  `OpCheckLockTimeVerify`, as in the advance escrow, and was left out of the spike.
- **Paying twice pays the financier twice.** Two payments to the same address are two locks, each
  settled in full. The overpayment is a matter between the parties, off chain.
- **The split is fixed when the address is built.** The financier's share depends on the advance
  actually paid and on the fee rate of the policy in force: the address can only be shown to the
  debtor once the advance is out. A partial repayment is not supported, by design.
- **The script does not know the invoice.** As with the advance, it commits to 32 bytes; that they
  are the commitment of this case is checked by the application.
- **The debtor's signature over the invoice hash was not built.** `OpCheckSigFromStack` (215) is
  in the SDK's opcode enum and, in rusty-kaspa `crypto/txscript`, pops a signature, a 32-byte
  message hash and a key, and checks a Schnorr signature on that hash as is, with no flag gating
  it. The catch for step 5: the SDK's `signMessage` signs a personal-message hash of the text, not
  the 32 bytes given, so the script must hold that hash (computed off chain, which needs a keyed
  BLAKE2b the repository does not ship yet), or the debtor's wallet must sign raw hashes. Not run
  on chain: feasible on paper, unproven.
- One public node, one network, one day. Mainnet is refused by the code.

## Consequences for step 5 (`feat/covenant-repayment`)

- The ledger builds the repayment address with `buildRepaymentCovenant` once the advance is paid,
  from `splitRepayment(invoice, advance, paid = invoice)`, a fixed miner fee, and the receipt
  commitment, and stores it on the case next to the escrow.
- The debtor page shows that address and the exact amount (the invoice). `KaspaLedger.repay`
  stops paying from the financier's wallet: it watches the address, then submits
  `buildRepaymentSpend` with the two outputs, which needs no key.
- The workflow must recognise the split by its outputs, not by a txid, and keep the payload-free
  spend apart from an advance anchor.
- The UI may then say: the split is enforced by the testnet-10 node, with the txids above. Until
  step 5 lands, the application still repays off chain and must say so (rule 7).
