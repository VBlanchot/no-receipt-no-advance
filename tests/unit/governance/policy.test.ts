import { describe, expect, it } from "vitest";

import { canonicalJson, sha256Hex } from "@/financing-ledger/receipt";
import { SCREEN_RULES_HASH } from "@/governance/input-screen";
import { CURRENT_POLICY, GovernancePolicy, policyHash, scoreRateBps } from "@/governance/policy";

import { policyJson, SUPPLIER_ADDRESS } from "../../fixtures/batipro";

const policy = GovernancePolicy.parse(policyJson);
const refuses = (patch: Record<string, unknown>) =>
  !GovernancePolicy.safeParse({ ...policyJson, ...patch }).success;

describe("GovernancePolicy", () => {
  it("caps the advance at 90 % and sets the financier fee at 2 % by default", () => {
    expect(policy.advanceRateCapBps).toBe(9_000);
    expect(policy.financierFeeBps).toBe(200);
  });

  it("holds its amounts as bigint sompi", () => {
    expect(policy.invoiceCapSompi).toBe(5_000_000_000_000n);
    expect(policy.approvalThresholdSompi).toBe(1_000_000_000_000n);
  });

  it.each([
    ["a rate cap above 100 %", { advanceRateCapBps: 10_001 }],
    ["a fractional rate cap", { advanceRateCapBps: 9_000.5 }],
    ["a negative fee", { financierFeeBps: -1 }],
    ["a cap per invoice given as a float", { invoiceCapSompi: 5e12 }],
    ["a zero approval threshold", { approvalThresholdSompi: "0" }],
    ["a version zero", { version: 0 }],
    ["a whitelist key that is not a SIREN", { supplierWhitelist: { BatiPro: SUPPLIER_ADDRESS } }],
    ["a mainnet address on file", { supplierWhitelist: { "100000009": "kaspa:qpbatipro" } }],
    ["a rule the hash would not cover", { maxScore: 100 }],
    ["no score band", { scoreBands: [] }],
    [
      "score bands from the lowest up",
      {
        scoreBands: [
          { minScore: 60, rateBps: 7_000 },
          { minScore: 80, rateBps: 9_000 },
        ],
      },
    ],
    [
      "a lower score that earns a higher rate",
      {
        scoreBands: [
          { minScore: 80, rateBps: 7_000 },
          { minScore: 60, rateBps: 9_000 },
        ],
      },
    ],
    ["a score band above the rate cap", { scoreBands: [{ minScore: 80, rateBps: 9_500 }] }],
    ["a score band over 100", { scoreBands: [{ minScore: 101, rateBps: 9_000 }] }],
  ])("refuses %s", (_label, patch) => expect(refuses(patch)).toBe(true));
});

describe("policyHash", () => {
  it("is the SHA-256 of the canonical JSON, amounts as decimal strings, so anyone can recompute it", () => {
    const wire = {
      ...policyJson,
      advanceRateCapBps: 9_000,
      scoreBands: [
        { minScore: 80, rateBps: 9_000 },
        { minScore: 60, rateBps: 7_000 },
      ],
      financierFeeBps: 200,
      screenRulesHash: SCREEN_RULES_HASH,
    };

    expect(policyHash(policy)).toBe(sha256Hex(canonicalJson(wire)));
  });

  it("is stable whatever the order of the rules and of the whitelist", () => {
    const other = "kaspatest:qqother7ulu4c25dh7fzec9zjyrmlhnkzrg4wmf89q7gzr3gfrsj3uz6";
    const forward = GovernancePolicy.parse({
      ...policyJson,
      supplierWhitelist: { "100000009": SUPPLIER_ADDRESS, "300000007": other },
    });
    const backward = GovernancePolicy.parse({
      supplierWhitelist: { "300000007": other, "100000009": SUPPLIER_ADDRESS },
      approvalThresholdSompi: 1_000_000_000_000n,
      invoiceCapSompi: 5_000_000_000_000n,
      version: 1,
    });

    expect(policyHash(backward)).toBe(policyHash(forward));
  });

  it.each([
    ["the version", { version: 2 }],
    ["the rate cap", { advanceRateCapBps: 9_001 }],
    ["a score band", { scoreBands: [{ minScore: 81, rateBps: 9_000 }] }],
    ["the screen tables", { screenRulesHash: "cd".repeat(32) }],
    ["the cap per invoice", { invoiceCapSompi: "5000000000001" }],
    ["the approval threshold", { approvalThresholdSompi: "999999999999" }],
    ["the financier fee", { financierFeeBps: 201 }],
    ["a whitelisted SIREN", { supplierWhitelist: { "100000008": SUPPLIER_ADDRESS } }],
    ["an address on file", { supplierWhitelist: { "100000009": `${SUPPLIER_ADDRESS}q` } }],
    ["an emptied whitelist", { supplierWhitelist: {} }],
  ])("changes with %s", (_label, patch) => {
    const changed = GovernancePolicy.parse({ ...policyJson, ...patch });

    expect(policyHash(changed)).not.toBe(policyHash(policy));
  });
});

describe("scoreRateBps", () => {
  it.each([
    [100, 9_000],
    [80, 9_000],
    [79, 7_000],
    [60, 7_000],
    [59, null],
    [0, null],
  ])("pays a score of %i the rate of its band: %s", (score, rate) => {
    expect(scoreRateBps(policy, score)).toBe(rate);
  });
});

describe("CURRENT_POLICY", () => {
  it("is a valid policy with the default cap and fee", () => {
    expect(GovernancePolicy.parse(CURRENT_POLICY)).toEqual(CURRENT_POLICY);
    expect(CURRENT_POLICY.advanceRateCapBps).toBe(9_000);
    expect(CURRENT_POLICY.financierFeeBps).toBe(200);
  });

  it("asks for a human above 1 000 KAS, which stays under its cap per invoice", () => {
    expect(CURRENT_POLICY.approvalThresholdSompi).toBe(1_000n * 100_000_000n);
    expect(CURRENT_POLICY.approvalThresholdSompi).toBeLessThan(CURRENT_POLICY.invoiceCapSompi);
  });

  it("carries the version of the rules it holds: bumped when the screen learnt its second tables", () => {
    expect(CURRENT_POLICY.version).toBe(6);
  });

  // Pinned on purpose: a change of the screen tables changes what a policy hash means. When this
  // fails, bump CURRENT_POLICY.version with the new tables, then pin the new hash.
  it("names the screen tables in force by their hash", () => {
    expect(CURRENT_POLICY.screenRulesHash).toBe(SCREEN_RULES_HASH);
    expect(SCREEN_RULES_HASH).toBe(
      "c61747b79ff1fcf3fb25bed681f3d18f0e88c86a34d5250ca2c4fa2e37149b6d",
    );
  });

  it("knows the demo supplier and its usual address", () => {
    expect(CURRENT_POLICY.supplierWhitelist["745420653"]).toBe(
      "kaspatest:qpfr6wyqamu5u7rfrp43700f72chrxq57fjauylwc6650jhftk32ql69ad7tt",
    );
  });
});
