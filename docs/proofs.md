# Covenant proof on testnet-10

Written by `scripts/prove-covenant.mjs` from one real run. Every id and every error below was returned by the network; nothing here is typed by hand. To renew it, run the script again.

The escrow pays out in one way only: exactly the advance, to the supplier, signed by the financier. The same financier key signed every spend below; they differ by the destination or by one sompi. The node accepted only the one that complies.

- **Date:** 2026-11-28T11:26:13.792Z
- **Network:** testnet-10
- **Node:** wss://vector-10.kaspa.green/kaspa/testnet-10/wrpc/borsh (kaspad 2.1.0)
- **Financier:** `kaspatest:qzvq27nekxvjq57ppff4sl0dq4s8y0xc0zcmalalddewurz7v8wcu5rcg6mxn`
- **Supplier:** `kaspatest:qpfr6wyqamu5u7rfrp43700f72chrxq57fjauylwc6650jhftk32ql69ad7tt`
- **Advance:** 200000000 sompi
- **Locked:** 200300000 sompi (what exceeds the advance is the miner fee)
- **Refund deadline:** DAA score 635330034
- **Commitment:** `cb35bcd4bd2059c3284dd8876bc7b7b313590448e8bd35a3b444db45045b71a7`, the SHA-256 of the text "nrna covenant proof 2026-11-28T11:26:13.792Z". It stands in for a receipt commitment: the script only sees 32 bytes.

## The escrow

Address: `kaspatest:pqkz8zgere662kl04rp5vmgcgsjvsv5ka4wx847w2gpe9aqc2f267jj9v9k9k`

Redeem script, which `buildAdvanceCovenant` rebuilds from the terms above:

```text
20cb35bcd4bd2059c3284dd8876bc7b7b313590448e8bd35a3b444db45045b71a775632098057a79b1992053c10a53587ded0560723cd878b1beffbf6b72ee0c5e61dd8eadb4519db9c324000020523d3880eef94e7869186b1f3de9f2b1719814f265de13eec6b547cae95da2a0ac88b9c20400c2eb0b9c6704f25dde25b02098057a79b1992053c10a53587ded0560723cd878b1beffbf6b72ee0c5e61dd8eac68
```

Locked by [`52102d8886ef067bb122d31c811fc7a6d52ba889d4daafabd5f912d0b5e91736`](https://api-tn10.kaspa.org/transactions/52102d8886ef067bb122d31c811fc7a6d52ba889d4daafabd5f912d0b5e91736?inputs=true&outputs=true&resolve_previous_outpoints=light).

## Refused: wrong destination

The financier signed a spend of 200000000 sompi to `kaspatest:qzvq27nekxvjq57ppff4sl0dq4s8y0xc0zcmalalddewurz7v8wcu5rcg6mxn`. Its id would have been `a49a96de4e5ba5b4c9fcaf17748ea653c154cbb6fb5b344fab6b10e3797504cc`. The node answered:

```text
RPC Server (remote error) -> Rejected transaction a49a96de4e5ba5b4c9fcaf17748ea653c154cbb6fb5b344fab6b10e3797504cc: failed to verify the signature script: script ran, but verification failed
```

## Refused: wrong amount

The financier signed a spend of 199999999 sompi to `kaspatest:qpfr6wyqamu5u7rfrp43700f72chrxq57fjauylwc6650jhftk32ql69ad7tt`. Its id would have been `0d1c018f5cccfba3befb1c34b1df110ebd6f8f4b692cc1dfea70167640973b28`. The node answered:

```text
RPC Server (remote error) -> Rejected transaction 0d1c018f5cccfba3befb1c34b1df110ebd6f8f4b692cc1dfea70167640973b28: failed to verify the signature script: false stack entry at end of script execution
```

## Accepted: compliant advance

The financier signed a spend of 200000000 sompi to `kaspatest:qpfr6wyqamu5u7rfrp43700f72chrxq57fjauylwc6650jhftk32ql69ad7tt`: [`4fb726fb3780e878c713f49d455fa39e1b69e148e12adffe827380a6a81b32a0`](https://api-tn10.kaspa.org/transactions/4fb726fb3780e878c713f49d455fa39e1b69e148e12adffe827380a6a81b32a0?inputs=true&outputs=true&resolve_previous_outpoints=light).

Read back from the indexer once accepted:

- **Accepting block:** `2ae8fa41a49ccad1581f6836aafc770df512960b4aba5c6b9128c831df3c63da`
- **Spends:** `52102d8886ef067bb122d31c811fc7a6d52ba889d4daafabd5f912d0b5e91736`
- **Only output:** 200000000 sompi to `kaspatest:qpfr6wyqamu5u7rfrp43700f72chrxq57fjauylwc6650jhftk32ql69ad7tt`
- **Payload:** `41494131cb35bcd4bd2059c3284dd8876bc7b7b313590448e8bd35a3b444db45045b71a7` ("AIA1", then the commitment)

# Receipt-bound flow on testnet-10

Written by `scripts/run-tn10-flow.mjs` from one real run. Every id and every refusal below was returned by the network or by the ledger; nothing here is typed by hand. To renew it, run the script again.

The run goes through the application's own code. The workflow and governance build each decision receipt, the Kaspa ledger locks the advance at the address derived from that receipt, and the same ledger pays it out or takes it back. No model was called and no research was attached: both decisions come from the frozen seed of their demo case, and each receipt says so.

- **Date:** 2026-11-28T12:35:32.768Z
- **Network:** testnet-10
- **Node:** wss://vector-10.kaspa.green/kaspa/testnet-10/wrpc/borsh (kaspad 2.1.0)
- **Ledger:** `kaspa`
- **Financier:** `kaspatest:qzvq27nekxvjq57ppff4sl0dq4s8y0xc0zcmalalddewurz7v8wcu5rcg6mxn`

## The receipt and its escrow

- **Demo case:** `nominal`, invoice FA-2026-0042 of 1000000000 sompi, supplier SIREN 745420653, debtor SIREN 552037806
- **Receipt:** [`proofs/tn10-advance-receipt.json`](proofs/tn10-advance-receipt.json), as the workflow built it
- **Decision:** grant, source `seed`, AI cost 0 micro-USD
- **Receipt hash:** `60e9408ce4d98b8ec1da4b2654161b00859d6f08fecd2bd0f7891f1ffeea08d0` (SHA-256 of the canonical JSON of the receipt)
- **Commitment:** `8eb3d4b19300c0e9df0aa5aefafd43e9acc6b61e344caa9a8ef0aca25ec54c70` (the 32 bytes the escrow script starts with)
- **Advance:** 900000000 sompi to `kaspatest:qpfr6wyqamu5u7rfrp43700f72chrxq57fjauylwc6650jhftk32ql69ad7tt`
- **Refund deadline:** 2027-01-28T00:00:00.000Z, held by the script as DAA score 687586304
- **Escrow:** `kaspatest:pqgh43cmyzwnlawe8t40k6p80wqck9s4vh7jz7zgcsqqtt9t9uelscxskd2l2`, mode `covenant`

Redeem script, which `receiptCovenant` rebuilds from the receipt, the financier's address and the deadline:

```text
208eb3d4b19300c0e9df0aa5aefafd43e9acc6b61e344caa9a8ef0aca25ec54c7075632098057a79b1992053c10a53587ded0560723cd878b1beffbf6b72ee0c5e61dd8eadb4519db9c324000020523d3880eef94e7869186b1f3de9f2b1719814f265de13eec6b547cae95da2a0ac88b9c20400e9a4359c670400bcfb28b02098057a79b1992053c10a53587ded0560723cd878b1beffbf6b72ee0c5e61dd8eac68
```

Locked by [`46ddaf0e71102e73c349876a9b10eac0b659e937e7eb0779c4f6a9fcf8e8a7c3`](https://api-tn10.kaspa.org/transactions/46ddaf0e71102e73c349876a9b10eac0b659e937e7eb0779c4f6a9fcf8e8a7c3?inputs=true&outputs=true&resolve_previous_outpoints=light).

## Refused: a receipt changed by one byte

The ledger was asked to release the advance on the same receipt with one character of its `inputHash` changed. It refused before anything was signed or submitted:

```text
RECEIPT_MISMATCH: The receipt does not rebuild the escrow address kaspatest:pqgh43cmyzwnlawe8t40k6p80wqck9s4vh7jz7zgcsqqtt9t9uelscxskd2l2.
```

## Refused: wrong destination

The financier signed a spend of 900000000 sompi to `kaspatest:qzvq27nekxvjq57ppff4sl0dq4s8y0xc0zcmalalddewurz7v8wcu5rcg6mxn`. Its id would have been `79a7f62e67a082729fd43f7972aabca8a439ceebca8ae240888a70a9369821e3`. The node answered:

```text
RPC Server (remote error) -> Rejected transaction 79a7f62e67a082729fd43f7972aabca8a439ceebca8ae240888a70a9369821e3: failed to verify the signature script: script ran, but verification failed
```

## Accepted: compliant advance

The workflow released 900000000 sompi to `kaspatest:qpfr6wyqamu5u7rfrp43700f72chrxq57fjauylwc6650jhftk32ql69ad7tt` through the ledger: [`cf02dcf7bbb6329965e4b183fdf84e007b2d95268bed33d7cf61cff058741fb5`](https://api-tn10.kaspa.org/transactions/cf02dcf7bbb6329965e4b183fdf84e007b2d95268bed33d7cf61cff058741fb5?inputs=true&outputs=true&resolve_previous_outpoints=light).

Read back from the indexer once accepted:

- **Accepting block:** `27f43e351786fd833b899979a7eb38cf6f36919c729e4382eeec1ccc0074ff2a`
- **Spends:** `46ddaf0e71102e73c349876a9b10eac0b659e937e7eb0779c4f6a9fcf8e8a7c3`
- **Only output:** 900000000 sompi to `kaspatest:qpfr6wyqamu5u7rfrp43700f72chrxq57fjauylwc6650jhftk32ql69ad7tt`
- **Payload:** `4149413160e9408ce4d98b8ec1da4b2654161b00859d6f08fecd2bd0f7891f1ffeea08d0` ("AIA1", then the receipt hash)

## Verified from the receipt alone

Recomputed from the receipt file and the two public terms of its escrow (the financier's address and the deadline), then compared with what the indexer shows:

- **Receipt hash:** `60e9408ce4d98b8ec1da4b2654161b00859d6f08fecd2bd0f7891f1ffeea08d0`, the 32 bytes the advance carries after "AIA1"
- **Escrow address:** `kaspatest:pqgh43cmyzwnlawe8t40k6p80wqck9s4vh7jz7zgcsqqtt9t9uelscxskd2l2`
- **Funded by the lock:** 900300000 sompi sent to that address
- **Spent by the advance:** its funds come from `kaspatest:pqgh43cmyzwnlawe8t40k6p80wqck9s4vh7jz7zgcsqqtt9t9uelscxskd2l2`
- **Anchored at:** 2026-11-28T12:35:33.958Z

## Expiry: funds locked and never advanced

A second receipt, on another invoice, was locked the same way with a deadline a few minutes ahead, and its advance was never paid.

- **Demo case:** `trapped`, invoice FA-2026-0043 of 1200000000 sompi, supplier SIREN 745420653, debtor SIREN 552037806
- **Receipt:** [`proofs/tn10-expiry-receipt.json`](proofs/tn10-expiry-receipt.json), as the workflow built it
- **Decision:** grant, source `seed`, AI cost 0 micro-USD
- **Receipt hash:** `da430fe7a657092c9b354418d7a1b6d0a709cb53f6598c1c1f1149e263297686` (SHA-256 of the canonical JSON of the receipt)
- **Commitment:** `340d24d2c9484c5d30df4e7c4419a5a5973749f36ea58aeee32a4485491d154d` (the 32 bytes the escrow script starts with)
- **Advance:** 1080000000 sompi to `kaspatest:qpfr6wyqamu5u7rfrp43700f72chrxq57fjauylwc6650jhftk32ql69ad7tt`
- **Refund deadline:** 2026-11-28T12:38:25.000Z, held by the script as DAA score 635337354
- **Escrow:** `kaspatest:pzp5dwsk6h7ym87ky6a40ru606tqwp09gtz7s35zp2yhvgvtg45lvynfmz6f9`, mode `covenant`

Redeem script, which `receiptCovenant` rebuilds from the receipt, the financier's address and the deadline:

```text
20340d24d2c9484c5d30df4e7c4419a5a5973749f36ea58aeee32a4485491d154d75632098057a79b1992053c10a53587ded0560723cd878b1beffbf6b72ee0c5e61dd8eadb4519db9c324000020523d3880eef94e7869186b1f3de9f2b1719814f265de13eec6b547cae95da2a0ac88b9c204007e5f409c67048a7ade25b02098057a79b1992053c10a53587ded0560723cd878b1beffbf6b72ee0c5e61dd8eac68
```

Locked by [`f799a20a624000605f109c85cf2380b7bc7c7d1b2f493977805911a2f846371d`](https://api-tn10.kaspa.org/transactions/f799a20a624000605f109c85cf2380b7bc7c7d1b2f493977805911a2f846371d?inputs=true&outputs=true&resolve_previous_outpoints=light).

## Refused: refund before the deadline

The ledger submitted the refund while the node was at DAA score 635335547. The node answered:

```text
RPC Server (remote error) -> Rejected transaction 003e8d432ae950b563f9bbf5bdac08bf1874bcb3f4111d23719073d7e6e89ade: transaction input #0 is not finalized
```

## Accepted: refund after the deadline

With the node at DAA score 635337361, the same refund was accepted: [`003e8d432ae950b563f9bbf5bdac08bf1874bcb3f4111d23719073d7e6e89ade`](https://api-tn10.kaspa.org/transactions/003e8d432ae950b563f9bbf5bdac08bf1874bcb3f4111d23719073d7e6e89ade?inputs=true&outputs=true&resolve_previous_outpoints=light).

Read back from the indexer once accepted:

- **Spends from:** `kaspatest:pzp5dwsk6h7ym87ky6a40ru606tqwp09gtz7s35zp2yhvgvtg45lvynfmz6f9`
- **Only output:** 1080000000 sompi to `kaspatest:qzvq27nekxvjq57ppff4sl0dq4s8y0xc0zcmalalddewurz7v8wcu5rcg6mxn`
- **Payload:** none

# Guided demo on testnet-10

A manual run of the application itself, not of a script: the `/demo` page of a local server started with `LEDGER="kaspa"`, clicked through in a browser on 2026-11-28 around 13:45 UTC. No automated test repeats it: the end-to-end tests run on the mock ledger. The transactions below were read back from the public indexer after the run.

## The case

- **Demo case:** `nominal`, invoice FA-2026-0042 of 1000000000 sompi, supplier SIREN 745420653, debtor SIREN 552037806
- **Receipt:** [`proofs/tn10-demo-receipt.json`](proofs/tn10-demo-receipt.json), as downloaded from the page
- **Decision:** grant, source `seed` (no model was called), AI cost 0 micro-USD
- **Receipt hash:** `234081312c0b2d6fe3a3efd769a94f5fbc0c154f76021b48c251e4acf755bf53`
- **Escrow:** `kaspatest:pzppdxx9wsnr4e6urz4yq683qjz9qp03jcmyx0etr55mtpvwutnnwukmfucd4`, mode `covenant`

## Lock, advance, repayment

- **Lock:** [`3e32f8d900e3d60fbf50f8b466441822b9dd25cbea3b51d8f084b5610b66df2f`](https://api-tn10.kaspa.org/transactions/3e32f8d900e3d60fbf50f8b466441822b9dd25cbea3b51d8f084b5610b66df2f?inputs=true&outputs=true&resolve_previous_outpoints=light), 900300000 sompi from the financier `kaspatest:qzvq27nekxvjq57ppff4sl0dq4s8y0xc0zcmalalddewurz7v8wcu5rcg6mxn` to the escrow.
- **Advance:** [`75e5643b92f7f4043f378280829deabf2cd2b8099c1aae440e228a5e0427eca5`](https://api-tn10.kaspa.org/transactions/75e5643b92f7f4043f378280829deabf2cd2b8099c1aae440e228a5e0427eca5?inputs=true&outputs=true&resolve_previous_outpoints=light), spends from the escrow, one output of 900000000 sompi to the supplier `kaspatest:qpfr6wyqamu5u7rfrp43700f72chrxq57fjauylwc6650jhftk32ql69ad7tt`, payload `41494131` followed by the receipt hash.
- **Repayment:** [`77e2e10dbbd2d56c720335d8475c62551f9f7792f746aa587267d9d85e35dcc2`](https://api-tn10.kaspa.org/transactions/77e2e10dbbd2d56c720335d8475c62551f9f7792f746aa587267d9d85e35dcc2?inputs=true&outputs=true&resolve_previous_outpoints=light), an ordinary payment of 80000000 sompi from the financier to the supplier: the balance of the invoice once the advance and the 2 % fee are kept. No script enforces this split (ADR 0002), and the debtor is not on chain.

## Verified on the /verify page

The downloaded receipt, pasted into `/verify` of the same server, passed the eight checks against the indexer: schema, hash, chain link, anchor, anchor date, escrow address, escrow funded, advance paid. With one character changed (score 82 to 83), five of the eight failed: hash, anchor, anchor date, escrow address and escrow funded.

# Repayment covenant proof on testnet-10

Written by `scripts/prove-repayment.mjs` from one real run. Every id and every error below was returned by the network; nothing here is typed by hand. To renew it, run the script again.

The debtor pays the invoice to the covenant, and the funds leave in one way only: the financier's share in output 0, the supplier's balance in output 1, nothing else. No key signs any spend below: the script alone tells them apart, and the node accepted only the one that complies.

- **Date:** 2026-11-28T20:41:58.821Z
- **Network:** testnet-10
- **Node:** wss://vector-10.kaspa.green/kaspa/testnet-10/wrpc/borsh (kaspad 2.1.0)
- **Invoice:** 1000000000 sompi, paid in full to the covenant by the lock below (the financier's wallet plays the debtor)
- **Financier:** `kaspatest:qqr3xu936cyfe6zgmxmp4qaerga9nmxdpfz4jnpxr4c8fk7cm5uk7d6c7uzp9`, owed 820000000 sompi: the advance of 800000000 and the fee that `splitRepayment` computes
- **Supplier:** `kaspatest:qpfr6wyqamu5u7rfrp43700f72chrxq57fjauylwc6650jhftk32ql69ad7tt`, owed the balance: 179000000 sompi
- **Miner fee:** 1000000 sompi, fixed by the script and taken from the balance
- **Commitment:** `d906c1cecd4be31d824c2ea120d231c708063916b238560ed91dcfb3b373b6cd`, the SHA-256 of the text "nrna repayment proof 2026-11-28T20:41:58.821Z". It only makes the address unique to this run.

## The covenant

Address: `kaspatest:pzcr6gndtdkhnyuvlwk7slq0m59gf8v44kdl80j9zgzag5xzk9wm598jc0hqz`

Redeem script, which `buildRepaymentCovenant` rebuilds from the terms above:

```text
20d906c1cecd4be31d824c2ea120d231c708063916b238560ed91dcfb3b373b6cd75b3519db4529d00c324000020071370b1d6089ce848d9b61a83b91a3a59eccd0a45594c261d7074dbd8dd396fac8800c2040035e0309d51c324000020523d3880eef94e7869186b1f3de9f2b1719814f265de13eec6b547cae95da2a0ac8851c200be044077ef30949c
```

Locked by [`9426076a549b3faa34a6fd65477e07fe7e622a5d4bb0267a1cb325f502c0f47c`](https://api-tn10.kaspa.org/transactions/9426076a549b3faa34a6fd65477e07fe7e622a5d4bb0267a1cb325f502c0f47c?inputs=true&outputs=true&resolve_previous_outpoints=light).

## Refused: financier short by one sompi, given to the supplier

- **Output 0:** 819999999 sompi to `kaspatest:qqr3xu936cyfe6zgmxmp4qaerga9nmxdpfz4jnpxr4c8fk7cm5uk7d6c7uzp9`
- **Output 1:** 179000001 sompi to `kaspatest:qpfr6wyqamu5u7rfrp43700f72chrxq57fjauylwc6650jhftk32ql69ad7tt`

Its id would have been `91efb5708fd793527d2352adcf630a5bcd9f609897284dbe639be910b13db488`. The node answered:

```text
RPC Server (remote error) -> Rejected transaction 91efb5708fd793527d2352adcf630a5bcd9f609897284dbe639be910b13db488: failed to verify the signature script: script ran, but verification failed
```

## Refused: supplier short by one sompi, given to the miner

- **Output 0:** 820000000 sompi to `kaspatest:qqr3xu936cyfe6zgmxmp4qaerga9nmxdpfz4jnpxr4c8fk7cm5uk7d6c7uzp9`
- **Output 1:** 178999999 sompi to `kaspatest:qpfr6wyqamu5u7rfrp43700f72chrxq57fjauylwc6650jhftk32ql69ad7tt`

Its id would have been `192282347caf144583803d511beda954cfa27f4fddf48c94fd15498f8a164679`. The node answered:

```text
RPC Server (remote error) -> Rejected transaction 192282347caf144583803d511beda954cfa27f4fddf48c94fd15498f8a164679: failed to verify the signature script: false stack entry at end of script execution
```

## Refused: wrong destination: the balance to the financier

- **Output 0:** 820000000 sompi to `kaspatest:qqr3xu936cyfe6zgmxmp4qaerga9nmxdpfz4jnpxr4c8fk7cm5uk7d6c7uzp9`
- **Output 1:** 179000000 sompi to `kaspatest:qqr3xu936cyfe6zgmxmp4qaerga9nmxdpfz4jnpxr4c8fk7cm5uk7d6c7uzp9`

Its id would have been `c8c0744fc1da6636e085464d77c3c5071397338a8478045c09f6bced0c491235`. The node answered:

```text
RPC Server (remote error) -> Rejected transaction c8c0744fc1da6636e085464d77c3c5071397338a8478045c09f6bced0c491235: failed to verify the signature script: script ran, but verification failed
```

## Accepted: compliant split

- **Output 0:** 820000000 sompi to `kaspatest:qqr3xu936cyfe6zgmxmp4qaerga9nmxdpfz4jnpxr4c8fk7cm5uk7d6c7uzp9`
- **Output 1:** 179000000 sompi to `kaspatest:qpfr6wyqamu5u7rfrp43700f72chrxq57fjauylwc6650jhftk32ql69ad7tt`

Submitted unsigned: [`8de4d490b7bf8528079a680eaf469b0dc6f47d0124d6d7798493b16290c6ca90`](https://api-tn10.kaspa.org/transactions/8de4d490b7bf8528079a680eaf469b0dc6f47d0124d6d7798493b16290c6ca90?inputs=true&outputs=true&resolve_previous_outpoints=light). Read back from the indexer once accepted:

- **Accepting block:** `e6314741496aa45d5154adf3ace0de59fed1cff25ae6759af988f6ce3ec49621`
- **Spends:** `9426076a549b3faa34a6fd65477e07fe7e622a5d4bb0267a1cb325f502c0f47c`
- **Output 0:** 820000000 sompi to `kaspatest:qqr3xu936cyfe6zgmxmp4qaerga9nmxdpfz4jnpxr4c8fk7cm5uk7d6c7uzp9`
- **Output 1:** 179000000 sompi to `kaspatest:qpfr6wyqamu5u7rfrp43700f72chrxq57fjauylwc6650jhftk32ql69ad7tt`
