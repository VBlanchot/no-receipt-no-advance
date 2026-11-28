import { createRequire } from "node:module";

import { describe, expect, it, vi } from "vitest";

import { offlineChain } from "../../../../scripts/proof/chain.mjs";
import { assertFeeCovered, attempt, lock, runProof } from "../../../../scripts/proof/harness.mjs";

// The real vendored SDK, offline: the lock and the fee are computed on real transactions.
const sdk: typeof import("../../../../vendor/kaspa-wasm/kaspa.js") = createRequire(import.meta.url)(
  "../../../../vendor/kaspa-wasm/kaspa.js",
);

const key = new sdk.PrivateKey("01".repeat(32));
const financier = { address: key.toAddress("testnet-10").toString(), key };
const SUPPLIER = "kaspatest:qpfr6wyqamu5u7rfrp43700f72chrxq57fjauylwc6650jhftk32ql69ad7tt";
const TWO_KAS = 200_000_000n;
const planned = { label: "compliant", compliant: true };

async function lockedAtSupplier() {
  const chain = offlineChain(sdk, financier.address);
  const lockTxid = await lock(sdk, chain, financier, { address: SUPPLIER, amount: TWO_KAS });
  return { chain, lockTxid };
}

describe("lock", () => {
  it("pays the covenant from the financier's coins and returns the paying transaction", async () => {
    const { chain, lockTxid } = await lockedAtSupplier();
    const [funded] = await chain.utxosOf(SUPPLIER);

    expect(funded?.outpoint.transactionId).toBe(lockTxid);
    expect(funded?.amount).toBe(TWO_KAS);
  });
});

describe("assertFeeCovered", () => {
  it("refuses a spend whose fee is under the relay minimum, before the node is asked", async () => {
    const { chain } = await lockedAtSupplier();
    const entries = await chain.utxosOf(SUPPLIER);
    const tx = sdk.createTransaction(entries, [{ address: SUPPLIER, amount: TWO_KAS }], 0n);

    expect(() => assertFeeCovered(sdk, tx, 0n)).toThrow(/under the relay minimum/);
    expect(() => assertFeeCovered(sdk, tx, 1_000_000n)).not.toThrow();
  });
});

describe("attempt", () => {
  const transaction = {
    id: "ab".repeat(32),
  } as unknown as import("../../../../vendor/kaspa-wasm/kaspa.js").Transaction;

  it("records an accepted spend", async () => {
    const chain = { submit: vi.fn(async () => transaction.id) };

    await expect(attempt(chain as never, planned, transaction)).resolves.toEqual({
      ...planned,
      txid: transaction.id,
      accepted: true,
    });
  });

  it("records the node's refusal word for word instead of throwing it", async () => {
    const answer = `Rejected transaction ${transaction.id}: failed to verify the signature script`;
    const chain = { submit: vi.fn(() => Promise.reject(new Error(answer))) };

    await expect(attempt(chain as never, planned, transaction)).resolves.toEqual({
      ...planned,
      txid: transaction.id,
      accepted: false,
      error: answer,
    });
  });
});

describe("runProof", () => {
  const proof = () => ({
    run: vi.fn(async () => ({
      escrowAddress: "kaspatest:p",
      redeemScript: "75",
      lockTxid: "10".repeat(32),
      attempts: [],
    })),
    failures: vi.fn(() => []),
    render: vi.fn(() => ""),
  });

  it("runs a dry run offline by default, and neither judges nor writes anything", async () => {
    const write = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const dry = proof();

    await runProof(sdk, [], dry);

    expect(dry.run).toHaveBeenCalledOnce();
    expect(dry.failures).not.toHaveBeenCalled();
    expect(dry.render).not.toHaveBeenCalled();
    expect(write).toHaveBeenLastCalledWith(expect.stringContaining("Dry run"));
    write.mockRestore();
  });

  it("refuses a key file that lies inside the repository, before connecting", async () => {
    const real = proof();
    const argv = ["--submit", "--financier-key", "package.json", "--supplier", SUPPLIER];

    await expect(runProof(sdk, argv, real)).rejects.toThrow();
    expect(real.run).not.toHaveBeenCalled();
  });
});
