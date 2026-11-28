import { describe, expect, it, vi } from "vitest";

import { generateKeypair } from "../../../scripts/keygen.mjs";

const privateKey = "ab".repeat(32);

/** Stands in for the vendored WASM SDK: a fake shows whether a key was drawn, the real one cannot. */
function fakeSdk() {
  const random = vi.fn(() => ({
    privateKey,
    toAddress: (network: string) => ({ toString: () => `address-on-${network}` }),
  }));
  return { Keypair: { random } };
}

describe("generateKeypair", () => {
  it("generates a testnet-10 keypair when no network is configured", () => {
    expect(generateKeypair(fakeSdk(), {})).toEqual({
      network: "testnet-10",
      address: "address-on-testnet-10",
      privateKey,
    });
  });

  it("derives the address for the configured testnet", () => {
    const keypair = generateKeypair(fakeSdk(), { KASPA_NETWORK: "testnet-12" });

    expect(keypair.address).toBe("address-on-testnet-12");
  });

  it.each(["mainnet", "devnet", "testnet", "testnet-10-mainnet"])(
    "refuses the network %s without generating any key",
    (network) => {
      const sdk = fakeSdk();

      expect(() => generateKeypair(sdk, { KASPA_NETWORK: network })).toThrow(/Testnet only/);
      expect(sdk.Keypair.random).not.toHaveBeenCalled();
    },
  );
});
