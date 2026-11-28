import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { financingService } from "@/infrastructure/composition/financing-service";

import { demoCase } from "../../../fixtures/composition";

const nominal = demoCase("nominal");
/** Blank means unset: whatever the machine running the tests exports, the defaults apply. */
const UNSET = ["LEDGER", "KASPA_NETWORK", "AI_PROVIDER", "RESEARCH_LIVE", "HMAC_SECRET"];

const reachedNetwork = vi.fn<typeof fetch>(() => {
  throw new Error("The default composition must not reach the network.");
});

beforeEach(() => {
  for (const name of UNSET) {
    vi.stubEnv(name, "");
  }
  vi.stubGlobal("fetch", reachedNetwork);
});

afterEach(() => {
  // Each test starts as a fresh server process would.
  globalThis.nrnaFinancingService = undefined;
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  reachedNetwork.mockClear();
});

describe("financingService, the service of the process", () => {
  it("is offline by default: mock ledger, seed decision, no request", async () => {
    const { workflow, ledger } = await financingService();

    const { status, receipt } = await workflow.submit(nominal.invoice, nominal.documentText);

    expect(ledger.mode).toBe("mock");
    expect(status).toBe("APPROVED");
    expect(receipt.source).toBe("seed");
    expect(Date.parse(receipt.timestamp)).toBeLessThanOrEqual(Date.now());
    expect(reachedNetwork).not.toHaveBeenCalled();
  });

  it("is built once: every caller gets the same workflow and the same cases", async () => {
    const first = await financingService();
    const second = await financingService();

    const submitted = await first.workflow.submit(nominal.invoice, nominal.documentText);

    expect(second).toBe(first);
    expect(second.workflow.getCase(submitted.id)).toBe(submitted);
  });

  it("survives a new evaluation of its module, as `next dev` does between two routes", async () => {
    const first = await financingService();

    vi.resetModules();
    const reloaded = await import("@/infrastructure/composition/financing-service");

    expect(reloaded.financingService).not.toBe(financingService);
    expect(await reloaded.financingService()).toBe(first);
  });

  it("does not keep a start that failed: the next call builds again", async () => {
    vi.stubEnv("LEDGER", "kaspa");
    await expect(financingService()).rejects.toThrow(/KASPA_FINANCIER_KEY_FILE/);

    vi.stubEnv("LEDGER", "mock");

    expect((await financingService()).ledger.mode).toBe("mock");
  });

  it("refuses to start on an environment it cannot read, instead of guessing", async () => {
    vi.stubEnv("KASPA_NETWORK", "mainnet");

    await expect(financingService()).rejects.toThrow(/Testnet only/);
  });
});
