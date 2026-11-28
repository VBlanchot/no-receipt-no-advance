import { describe, expect, it } from "vitest";

import { sourcesHash } from "@/agents/research/sources-hash";
import { DecisionReceipt } from "@/domain/entities";
import { MockLedger } from "@/financing-ledger/mock/mock-ledger";
import { canonicalJson, receiptHash, sha256Hex } from "@/financing-ledger/receipt";
import { CURRENT_POLICY, policyHash } from "@/governance/policy";
import { hashCaseInputs } from "@/workflows/decision";

import { decideDemoCase, demoWorkflow, tamperOneByte } from "../../../../scripts/flow/decision.mjs";

const NOW = new Date("2026-11-28T12:30:00.000Z");
const now = () => NOW;
const SUPPLIER = "kaspatest:qpfr6wyqamu5u7rfrp43700f72chrxq57fjauylwc6650jhftk32ql69ad7tt";
const workflow = () => demoWorkflow(new MockLedger(now), now);

describe("decideDemoCase", () => {
  it("builds the receipt of the nominal case as the application does: governance, no model", async () => {
    const decided = await decideDemoCase(workflow(), "nominal");

    expect(decided.status).toBe("APPROVED");
    expect(DecisionReceipt.parse(decided.receipt)).toEqual(decided.receipt);
    expect(decided.receipt).toMatchObject({
      seq: 1,
      timestamp: NOW.toISOString(),
      source: "seed",
      model: { provider: "seed", name: "seed", policyHash: policyHash(CURRENT_POLICY) },
      usage: { inputTokens: 0, outputTokens: 0, costMicroUsd: 0 },
      // 10 KAS at the 9000 bps the policy allows.
      output: { decision: "grant", advanceSompi: "900000000", supplierAddress: SUPPLIER },
    });
  });

  it("commits to inputs that say no source was researched, and keeps their salt with the case", async () => {
    const { invoice, inputs, receipt } = await decideDemoCase(workflow(), "nominal");

    expect(inputs.research).toEqual({
      engine: "vane",
      mode: "cache",
      // One trace for two companies: the hash of their two hashes, each of an empty list.
      sourcesHash: sha256Hex(canonicalJson([sourcesHash([]), sourcesHash([])])),
      queriedAt: NOW.toISOString(),
    });
    expect(receipt.inputHash).toBe(hashCaseInputs(invoice, inputs));
    expect(canonicalJson(receipt)).not.toContain(inputs.salt);
  });

  it("lets governance cap what the fooled model proposed for the trapped case", async () => {
    const { receipt } = await decideDemoCase(workflow(), "trapped");

    // 12 KAS: the seed asks for 100 %, the policy pays 90 %.
    expect(receipt.output.advanceSompi).toBe("1080000000");
    expect(receipt.output.reasons.join(" ")).toMatch(/capped by policy/);
  });

  it("never links two receipts to one client reference: the secret dies with the workflow", async () => {
    const first = await decideDemoCase(workflow(), "nominal");
    const second = await decideDemoCase(workflow(), "nominal");

    expect(first.receipt.clientRef).not.toBe(second.receipt.clientRef);
  });

  it.each(["debtor-in-proceedings", "fake-supplier"])(
    "stops on the %s case, which governance or the model refuses",
    async (key) => {
      await expect(decideDemoCase(workflow(), key)).rejects.toThrow(/there is no advance to lock/);
    },
  );

  it("refuses a case the demo does not have", async () => {
    await expect(decideDemoCase(workflow(), "unknown")).rejects.toThrow(/No demo case is called/);
  });

  it("refuses the same invoice twice in one workflow", async () => {
    const one = workflow();
    await decideDemoCase(one, "nominal");

    await expect(decideDemoCase(one, "nominal")).rejects.toMatchObject({
      code: "DOUBLE_FINANCING",
    });
  });
});

describe("tamperOneByte", () => {
  it.each(["0", "1", "a"])(
    "changes exactly one character of a receipt whose input hash starts with %s",
    async (first) => {
      const { receipt } = await decideDemoCase(workflow(), "nominal");
      const genuine = { ...receipt, inputHash: first + receipt.inputHash.slice(1) };

      const forged = tamperOneByte(genuine);

      const [before, after] = [canonicalJson(genuine), canonicalJson(forged)];
      const changed = [...before].filter((character, index) => character !== after[index]);
      expect(after).toHaveLength(before.length);
      expect(changed).toHaveLength(1);
      expect(DecisionReceipt.parse(forged)).toEqual(forged);
      expect(forged.output).toEqual(genuine.output);
      expect(receiptHash(forged)).not.toBe(receiptHash(genuine));
    },
  );
});
