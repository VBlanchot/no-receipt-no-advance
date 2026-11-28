import { describe, expect, it } from "vitest";

import { Invoice, RiskAssessment } from "@/domain/entities";
import { cappedAdvance, decideAdvance } from "@/governance/advance";
import { GovernancePolicy } from "@/governance/policy";

import { assessmentJson, invoiceJson, policyJson } from "../../fixtures/batipro";

const policy = GovernancePolicy.parse(policyJson);
/** No cap per invoice in the way, to look at the rate alone on very large amounts. */
const uncapped = GovernancePolicy.parse({ ...policyJson, invoiceCapSompi: 10n ** 30n });
const invoice = (patch: Record<string, unknown> = {}) =>
  Invoice.parse({ ...invoiceJson, ...patch });
const assessment = (patch: Record<string, unknown> = {}) =>
  RiskAssessment.parse({ ...assessmentJson, ...patch });

const REFUSED = { decision: "refuse", advanceSompi: 0n, status: "REFUSED" };

describe("cappedAdvance", () => {
  it("follows the model below the cap", () => {
    expect(cappedAdvance(1_000_000_000_000n, 8_000, policy)).toBe(800_000_000_000n);
  });

  it("caps at 90 % when the model proposes 100 %", () => {
    expect(cappedAdvance(1_000_000_000_000n, 10_000, policy)).toBe(900_000_000_000n);
  });

  it("caps the amount per invoice after the rate", () => {
    expect(cappedAdvance(10_000_000_000_000n, 9_000, policy)).toBe(5_000_000_000_000n);
  });

  it.each([
    [12_345n, 11_110n],
    [9_007_199_254_740_993n, 8_106_479_329_266_893n],
    [2_870_000_000_000_000_011n, 2_583_000_000_000_000_009n],
  ])("advances exactly 90 %% of %s sompi, truncated, with no float rounding", (amount, advance) => {
    expect(cappedAdvance(amount, 10_000, uncapped)).toBe(advance);
  });
});

describe("decideAdvance", () => {
  it("approves the BatiPro invoice at the proposed 90 %", () => {
    expect(decideAdvance(invoice(), assessment(), policy)).toEqual({
      decision: "grant",
      advanceSompi: 900_000_000_000n,
      status: "APPROVED",
      reasons: assessmentJson.reasons,
    });
  });

  it("caps at 90 % when the LLM proposes 100 %, and says so in the reasons", () => {
    const outcome = decideAdvance(invoice(), assessment({ advanceRateBps: 10_000 }), policy);

    expect(outcome).toMatchObject({ advanceSompi: 900_000_000_000n, status: "APPROVED" });
    expect(outcome.reasons).toEqual([
      ...assessmentJson.reasons,
      "Advance rate capped by policy: 10000 bps proposed, 9000 bps applied.",
    ]);
  });

  it("refuses with a zero advance when the LLM refuses, whatever rate it proposes", () => {
    const outcome = decideAdvance(invoice(), assessment({ decision: "refuse" }), policy);

    expect(outcome).toMatchObject(REFUSED);
    expect(outcome.reasons).toContain("The risk model refused the invoice.");
  });

  it("refuses a supplier that is not on the whitelist", () => {
    const outcome = decideAdvance(invoice({ supplierSiren: "300000007" }), assessment(), policy);

    expect(outcome).toMatchObject(REFUSED);
    expect(outcome.reasons).toContain("Supplier SIREN is not on the whitelist.");
  });

  it("refuses an address that is not the supplier's usual one (fake-supplier fraud)", () => {
    const fraud = invoice({ supplierAddress: "kaspatest:qqfraudster7ulu4c25dh7fzec9zjyrmlhnkz" });
    const outcome = decideAdvance(fraud, assessment(), policy);

    expect(outcome).toMatchObject(REFUSED);
    expect(outcome.reasons).toContain("Supplier address is not the usual address on file.");
  });

  it("refuses an invoice too small to advance a single sompi", () => {
    const outcome = decideAdvance(invoice({ amount: "1" }), assessment(), policy);

    expect(outcome).toMatchObject(REFUSED);
    expect(outcome.reasons).toContain("The capped advance is zero.");
  });

  it("keeps the model's reasons in front of every refusal reason", () => {
    const stranger = invoice({ supplierSiren: "300000007" });
    const outcome = decideAdvance(stranger, assessment({ decision: "refuse" }), policy);

    expect(outcome.reasons).toEqual([
      ...assessmentJson.reasons,
      "The risk model refused the invoice.",
      "Supplier SIREN is not on the whitelist.",
    ]);
  });

  it("waits for a human above the approval threshold", () => {
    const outcome = decideAdvance(invoice({ amount: "1200000000000" }), assessment(), policy);

    expect(outcome).toMatchObject({
      decision: "grant",
      advanceSompi: 1_080_000_000_000n,
      status: "PENDING_APPROVAL",
    });
    expect(outcome.reasons).toContain(
      "Advance above the human approval threshold of 1000000000000 sompi.",
    );
  });

  it("approves an advance exactly at the threshold", () => {
    const atThreshold = decideAdvance(invoice(), assessment({ advanceRateBps: 10_000 }), {
      ...policy,
      advanceRateCapBps: 10_000,
    });

    expect(atThreshold).toMatchObject({ advanceSompi: 1_000_000_000_000n, status: "APPROVED" });
  });

  it("says when the advance sits at the cap per invoice", () => {
    const outcome = decideAdvance(invoice({ amount: "10000000000000" }), assessment(), policy);

    expect(outcome).toMatchObject({ advanceSompi: 5_000_000_000_000n, status: "PENDING_APPROVAL" });
    expect(outcome.reasons).toContain("Advance is at the cap per invoice of 5000000000000 sompi.");
  });

  it("sends suspicious content to a human even under the threshold, with the same advance", () => {
    const outcome = decideAdvance(invoice(), assessment({ suspiciousContent: true }), policy);

    expect(outcome).toMatchObject({ advanceSompi: 900_000_000_000n, status: "PENDING_APPROVAL" });
    expect(outcome.reasons).toContain(
      "Suspicious content reported by the model: a human must approve.",
    );
  });

  it.each([
    ["an approved invoice", {}, {}],
    ["a trapped invoice asking for 100 %", {}, { advanceRateBps: 10_000 }],
    ["an invoice above the threshold", { amount: "1200000000000" }, {}],
    ["a refusal by the model", {}, { decision: "refuse" }],
    ["a supplier off the whitelist", { supplierSiren: "300000007" }, {}],
  ])("never lets suspicious content raise anything for %s", (_label, invoicePatch, patch) => {
    const clean = decideAdvance(invoice(invoicePatch), assessment(patch), policy);
    const suspicious = decideAdvance(
      invoice(invoicePatch),
      assessment({ ...patch, suspiciousContent: true }),
      policy,
    );

    expect(suspicious.advanceSompi).toBe(clean.advanceSompi);
    expect(suspicious.decision).toBe(clean.decision);
    expect(suspicious.status).not.toBe("APPROVED");
  });
});
