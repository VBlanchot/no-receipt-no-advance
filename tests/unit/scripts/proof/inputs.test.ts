import { describe, expect, it } from "vitest";

import { parseProofOptions } from "../../../../scripts/proof/inputs.mjs";

const SUPPLIER = "kaspatest:qpfr6wyqamu5u7rfrp43700f72chrxq57fjauylwc6650jhftk32ql69ad7tt";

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
