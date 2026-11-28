import { createRequire } from "node:module";
import { join, resolve } from "node:path";

import { describe, expect, it } from "vitest";

import {
  assertOutsideRepository,
  loadFinancierKey,
  parseProofOptions,
} from "../../../../scripts/proof/inputs.mjs";

// The real vendored SDK, offline: only it derives the address a key really has.
const sdk: typeof import("../../../../vendor/kaspa-wasm/kaspa.js") = createRequire(import.meta.url)(
  "../../../../vendor/kaspa-wasm/kaspa.js",
);

const SUPPLIER = "kaspatest:qpfr6wyqamu5u7rfrp43700f72chrxq57fjauylwc6650jhftk32ql69ad7tt";
const NETWORK = "testnet-10";
/** A key that guards nothing: it only has to be recognisable if a message leaked it. */
const PRIVATE_KEY = "01".repeat(32);
const ADDRESS = new sdk.PrivateKey(PRIVATE_KEY).toAddress(NETWORK).toString();
const keyFile = (patch: Record<string, unknown> = {}) =>
  JSON.stringify({ network: NETWORK, address: ADDRESS, privateKey: PRIVATE_KEY, ...patch });

describe("parseProofOptions", () => {
  it("is a dry run when nothing is asked: submitting is never the default", () => {
    expect(parseProofOptions([])).toEqual({ submit: false });
  });

  it("reads the key file and the supplier of a real run", () => {
    const argv = ["--submit", "--financier-key", "/keys/financier.json", "--supplier", SUPPLIER];

    expect(parseProofOptions(argv)).toEqual({
      submit: true,
      financierKeyFile: "/keys/financier.json",
      supplierAddress: SUPPLIER,
    });
  });

  it.each([
    [["--submit"]],
    [["--submit", "--financier-key", "/keys/financier.json"]],
    [["--submit", "--supplier", SUPPLIER]],
  ])("refuses a real run that lacks the key file or the supplier: %j", (argv) => {
    expect(() => parseProofOptions(argv)).toThrow(/--submit needs/);
  });

  it.each([[["--financier-key", "/keys/financier.json"]], [["--supplier", SUPPLIER]]])(
    "refuses a key or a supplier given to a dry run instead of ignoring it: %j",
    (argv) => {
      expect(() => parseProofOptions(argv)).toThrow(/dry run/);
    },
  );

  it.each([[["--mainnet"]], [["submit"]], [["--submit=maybe"]]])(
    "refuses what it does not understand: %j",
    (argv) => {
      expect(() => parseProofOptions(argv)).toThrow(TypeError);
    },
  );
});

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

    expect(address).toBe(ADDRESS);
    expect(key.toAddress(NETWORK).toString()).toBe(ADDRESS);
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
