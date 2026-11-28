import { describe, expect, it } from "vitest";

import { loadEnv } from "@/infrastructure/config/env";

/** What the web research uses when nothing is set: the local Vane and its two models. */
const VANE_DEFAULTS = {
  VANE_URL: "http://localhost:3000",
  VANE_CHAT_MODEL: "claude-haiku-5-5",
  VANE_EMBEDDING_MODEL: "mixedbread-ai/mxbai-embed-large-v1",
  VANE_TIMEOUT_MS: 300_000,
};

describe("loadEnv", () => {
  it("defaults to the offline mock ledger on testnet-10, with no key and nothing to set", () => {
    expect(loadEnv({})).toEqual({
      LEDGER: "mock",
      KASPA_NETWORK: "testnet-10",
      RESEARCH_LIVE: false,
      DATABASE_URL: "file:.data/proofpay.db",
      ...VANE_DEFAULTS,
    });
  });

  it("reads a Turso database and its token", () => {
    const turso = { DATABASE_URL: "libsql://proofpay.turso.io", DATABASE_AUTH_TOKEN: "token" };

    expect(loadEnv(turso)).toMatchObject(turso);
  });

  it("accepts the real Kaspa ledger on any testnet", () => {
    expect(loadEnv({ LEDGER: "kaspa", KASPA_NETWORK: "testnet-12" })).toMatchObject({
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

  it("reads where the financier's key file is, and needs none for the mock ledger", () => {
    const keyFile = "/keys/financier.json";

    expect(loadEnv({})).not.toHaveProperty("KASPA_FINANCIER_KEY_FILE");
    expect(loadEnv({ KASPA_FINANCIER_KEY_FILE: " " })).not.toHaveProperty(
      "KASPA_FINANCIER_KEY_FILE",
    );
    expect(loadEnv({ KASPA_FINANCIER_KEY_FILE: keyFile }).KASPA_FINANCIER_KEY_FILE).toBe(keyFile);
  });

  it("has no API token unless one is set, so the API stays closed by default", () => {
    expect(loadEnv({}).API_TOKEN).toBeUndefined();
    expect(loadEnv({ API_TOKEN: "  " }).API_TOKEN).toBeUndefined();
    expect(loadEnv({ API_TOKEN: "test-token" }).API_TOKEN).toBe("test-token");
  });

  it("has no HMAC secret unless one is set: no default secret is written anywhere", () => {
    expect(loadEnv({})).not.toHaveProperty("HMAC_SECRET");
    expect(loadEnv({ HMAC_SECRET: " " })).not.toHaveProperty("HMAC_SECRET");
    expect(loadEnv({ HMAC_SECRET: "test-only-secret" }).HMAC_SECRET).toBe("test-only-secret");
  });

  it("keeps the company research offline unless RESEARCH_LIVE says true", () => {
    expect(loadEnv({ RESEARCH_LIVE: "" }).RESEARCH_LIVE).toBe(false);
    expect(loadEnv({ RESEARCH_LIVE: "false" }).RESEARCH_LIVE).toBe(false);
    expect(loadEnv({ RESEARCH_LIVE: "true" }).RESEARCH_LIVE).toBe(true);
  });

  it("refuses a RESEARCH_LIVE that is neither yes nor no, instead of guessing", () => {
    expect(() => loadEnv({ RESEARCH_LIVE: "maybe" })).toThrow();
  });

  it("treats blank values as unset", () => {
    expect(
      loadEnv({ LEDGER: "  ", KASPA_NETWORK: "", VANE_URL: " ", AI_PROVIDER: "", AI_MODEL: " " }),
    ).toEqual(loadEnv({}));
  });

  it("reads where Vane runs, which models it uses and how long a search may take", () => {
    const vane = {
      VANE_URL: "https://vane.example:3001",
      VANE_CHAT_MODEL: "another-chat-model",
      VANE_EMBEDDING_MODEL: "another-embedding-model",
      VANE_TIMEOUT_MS: "120000",
    };

    expect(loadEnv(vane)).toMatchObject({ ...vane, VANE_TIMEOUT_MS: 120_000 });
  });

  it.each([
    { VANE_URL: "localhost:3000" },
    { VANE_URL: "ftp://localhost:3000" },
    { VANE_TIMEOUT_MS: "0" },
    { VANE_TIMEOUT_MS: "1.5" },
    { VANE_TIMEOUT_MS: "soon" },
    { VANE_TIMEOUT_MS: "600000" },
  ])("refuses the Vane setting %j", (setting) => {
    expect(() => loadEnv(setting)).toThrow();
  });

  it("configures no model provider by default: the app runs offline and keyless", () => {
    expect(loadEnv({})).not.toHaveProperty("AI_PROVIDER");
    expect(loadEnv({})).not.toHaveProperty("AI_MODEL");
  });

  it.each(["anthropic", "google", "openai", "mistral", "ollama"])(
    "accepts the model provider %s with a model id",
    (provider) => {
      expect(loadEnv({ AI_PROVIDER: provider, AI_MODEL: "some-model" })).toMatchObject({
        AI_PROVIDER: provider,
        AI_MODEL: "some-model",
      });
    },
  );

  it("refuses an unknown model provider", () => {
    expect(() => loadEnv({ AI_PROVIDER: "acme" })).toThrow();
  });

  it.each(["ANTHROPIC_API_KEY", "GOOGLE_API_KEY", "OPENAI_API_KEY", "MISTRAL_API_KEY"])(
    "reads %s when there is one, and needs none",
    (name) => {
      expect(loadEnv({ [name]: "sk-test" })).toMatchObject({ [name]: "sk-test" });
      expect(loadEnv({ [name]: " " })).not.toHaveProperty(name);
    },
  );
});
