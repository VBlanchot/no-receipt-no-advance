import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CURRENT_POLICY } from "@/governance/policy";
import { answerCase, financingService } from "@/infrastructure/composition/financing-service";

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
    expect(await second.workflow.getCase(submitted.id)).toEqual(submitted);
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

describe("answerCase, the way out of every case", () => {
  it("runs the step on the service of the process, under the policy in force", async () => {
    const view = await answerCase((workflow) =>
      workflow.submit(nominal.invoice, nominal.documentText),
    );
    const { workflow, policy } = await financingService();

    expect(policy).toBe(CURRENT_POLICY);
    expect(view.governance.version).toBe(CURRENT_POLICY.version);
    expect((await workflow.getCase(view.id)).status).toBe(view.status);
  });

  it("always says which ledger and which escrow mode the case runs on", async () => {
    const view = await answerCase((workflow) =>
      workflow.submit(nominal.invoice, nominal.documentText),
    );

    expect(view.ledger).toEqual({ mode: "mock", escrowMode: "payload" });
  });

  it("lets a refusal of the step through, with its code", async () => {
    await expect(answerCase((workflow) => workflow.getCase("case-unknown"))).rejects.toMatchObject({
      code: "CASE_NOT_FOUND",
    });
  });
});
