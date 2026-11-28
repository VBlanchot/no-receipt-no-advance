import { describe, expect, it } from "vitest";

import { loadEnv } from "@/infrastructure/config/env";

describe("loadEnv", () => {
  it("defaults to the offline mock ledger on testnet-10", () => {
    expect(loadEnv({})).toEqual({ LEDGER: "mock", KASPA_NETWORK: "testnet-10" });
  });

  it("accepts the real Kaspa ledger on any testnet", () => {
    expect(loadEnv({ LEDGER: "kaspa", KASPA_NETWORK: "testnet-12" })).toEqual({
      LEDGER: "kaspa",
      KASPA_NETWORK: "testnet-12",
    });
  });

  it.each(["mainnet", "testnet", "testnet-10-mainnet"])("refuses the network %s", (network) => {
    expect(() => loadEnv({ KASPA_NETWORK: network })).toThrow(/Testnet only/);
  });

  it("refuses an unknown ledger backend", () => {
    expect(() => loadEnv({ LEDGER: "ethereum" })).toThrow();
  });

  it("has no API token unless one is set, so the API stays closed by default", () => {
    expect(loadEnv({}).API_TOKEN).toBeUndefined();
    expect(loadEnv({ API_TOKEN: "  " }).API_TOKEN).toBeUndefined();
    expect(loadEnv({ API_TOKEN: "test-token" }).API_TOKEN).toBe("test-token");
  });

  it("treats blank values as unset", () => {
    expect(loadEnv({ LEDGER: "  ", KASPA_NETWORK: "" })).toEqual({
      LEDGER: "mock",
      KASPA_NETWORK: "testnet-10",
    });
  });
});
