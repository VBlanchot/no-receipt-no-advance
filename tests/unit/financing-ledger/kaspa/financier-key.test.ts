import { join, resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { assertOutsideRepository, loadFinancierKey } from "@/financing-ledger/kaspa/financier-key";

// The real vendored SDK, offline: only it derives the address a key really has.
import { FINANCIER, NETWORK, sdk, SUPPLIER } from "../../../fixtures/fake-kaspa";

/** A key that guards nothing: it only has to be recognisable if a message leaked it. */
const PRIVATE_KEY = "01".repeat(32);
const keyFile = (patch: Record<string, unknown> = {}) =>
  JSON.stringify({ network: NETWORK, address: FINANCIER, privateKey: PRIVATE_KEY, ...patch });

describe("assertOutsideRepository", () => {
  const repository = resolve("/work/no-receipt-no-advance");

  it("accepts a key file kept next to the repository", () => {
    expect(() =>
      assertOutsideRepository(resolve("/work/keys/financier.json"), repository),
    ).not.toThrow();
  });

  it.each(["financier.json", join("keys", "financier.json"), join("..keys", "financier.json")])(
    "refuses %s inside the repository",
    (inside) => {
      expect(() => assertOutsideRepository(join(repository, inside), repository)).toThrow(
        /inside the repository/,
      );
    },
  );
});

describe("loadFinancierKey", () => {
  it("returns the address and a key the SDK can sign with", () => {
    const { address, key } = loadFinancierKey(sdk, keyFile(), NETWORK);

    expect(address).toBe(FINANCIER);
    expect(key.toAddress(NETWORK).toString()).toBe(FINANCIER);
  });

  it.each(["mainnet", "testnet-11"])("refuses a key generated for %s", (network) => {
    expect(() => loadFinancierKey(sdk, keyFile({ network }), NETWORK)).toThrow(/testnet-10/);
  });

  it("refuses a private key that is not the key of the address in the file", () => {
    expect(() => loadFinancierKey(sdk, keyFile({ address: SUPPLIER }), NETWORK)).toThrow(
      /not the key of its address/,
    );
  });

  it.each([
    ["not JSON", `privateKey=${PRIVATE_KEY}`],
    ["a truncated key", keyFile({ privateKey: PRIVATE_KEY.slice(2) })],
    ["an upper-case key", keyFile({ privateKey: PRIVATE_KEY.replace("01", "0A") })],
    ["no address", keyFile({ address: undefined })],
    ["a wrong address", keyFile({ address: SUPPLIER })],
  ])("refuses %s without repeating a single byte of the key", (_case, text) => {
    const refusal = (() => {
      try {
        loadFinancierKey(sdk, text, NETWORK);
        return "";
      } catch (error) {
        return String(error);
      }
    })();

    expect(refusal).toMatch(/key file/);
    expect(refusal).not.toContain("0101");
  });
});
