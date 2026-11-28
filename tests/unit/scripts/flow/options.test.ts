import { describe, expect, it } from "vitest";

import { parseFlowOptions } from "../../../../scripts/flow/options.mjs";

describe("parseFlowOptions", () => {
  it("is a dry run when nothing is asked: submitting is never the default", () => {
    expect(parseFlowOptions([])).toEqual({ submit: false });
  });

  it("reads the key file of a real run", () => {
    expect(parseFlowOptions(["--submit", "--financier-key", "/keys/financier.json"])).toEqual({
      submit: true,
      financierKeyFile: "/keys/financier.json",
    });
  });

  it("refuses a real run that has no key to sign with", () => {
    expect(() => parseFlowOptions(["--submit"])).toThrow(/--submit needs the financier's key/);
  });

  it("refuses a key given to a dry run instead of ignoring it", () => {
    expect(() => parseFlowOptions(["--financier-key", "/keys/financier.json"])).toThrow(
      /A dry run draws its own throwaway key/,
    );
  });

  it.each([[["--supplier", "kaspatest:qq"]], [["--sumbit"]], [["now"]]])(
    "refuses what it does not know, so a typo never becomes a dry run: %j",
    (argv) => {
      expect(() => parseFlowOptions(argv)).toThrow();
    },
  );
});
