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
