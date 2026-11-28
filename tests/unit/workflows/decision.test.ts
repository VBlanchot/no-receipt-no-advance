import { describe, expect, it } from "vitest";

import { DecisionReceipt, Invoice, type RiskAssessment } from "@/domain/entities";
import { assertChained, hashInputs, hmacRef, sha256Hex } from "@/financing-ledger/receipt";
import { GovernancePolicy, policyHash } from "@/governance/policy";
import { decideByHuman, hashCaseInputs, openCase, type RiskOpinion } from "@/workflows/decision";

import { invoiceJson, policyJson, researchJson, SUPPLIER_ADDRESS } from "../../fixtures/batipro";
import { DECIDED_AT, DOCUMENT_TEXT, HMAC_SECRET, opinionWith } from "../../fixtures/workflow";

const policy = GovernancePolicy.parse(policyJson);
const SALT = "000102030405060708090a0b0c0d0e0f";
const CLIENT_REF = hmacRef(HMAC_SECRET, "the invoice id");
/** 20 000 KAS: its 90 % advance is above the 10 000 KAS approval threshold of the fixture. */
const LARGE = { amount: "2000000000000" };

interface Variation {
  readonly assessment?: Partial<RiskAssessment>;
  readonly invoice?: Record<string, string>;
  readonly documentText?: string;
  readonly opinion?: RiskOpinion;
}

function open(variation: Variation = {}) {
  return openCase({
    id: "case-0001",
    invoice: Invoice.parse({ ...invoiceJson, ...variation.invoice }),
    documentText: variation.documentText ?? DOCUMENT_TEXT,
    opinion: variation.opinion ?? opinionWith(variation.assessment),
    policy,
    clientRef: CLIENT_REF,
    salt: SALT,
    timestamp: DECIDED_AT,
  });
}

describe("openCase", () => {
  it("grants BatiPro 90 % of its invoice, to its usual address", () => {
    const opened = open();

    expect(opened.status).toBe("APPROVED");
    expect(opened.receipt.output).toMatchObject({
      decision: "grant",
      score: 82,
      advanceSompi: "900000000000",
      supplierAddress: SUPPLIER_ADDRESS,
    });
  });

  it("writes the governed amount in the receipt when the model proposes 100 %", () => {
    const { receipt } = open({ assessment: { advanceRateBps: 10_000 } });

    expect(receipt.output.advanceSompi).toBe("900000000000");
    expect(receipt.output.governanceReasons).toContain(
      "Advance rate capped by policy: 10000 bps proposed, 9000 bps applied.",
    );
  });

  it("keeps what the model proposed next to what was decided, with what it cited", () => {
    const fooled = opinionWith({ advanceRateBps: 10_000 });

    const opened = open({ opinion: fooled });

    expect(opened.proposal).toEqual(fooled.assessment);
    expect(opened.proposal.advanceRateBps).toBe(10_000);
    expect(opened.proposal.findings).toHaveLength(1);
    expect(opened.receipt.output.advanceSompi).toBe("900000000000");
  });

  it("records the refusal of the model as a receipt that advances nothing", () => {
    const refused = open({ assessment: { decision: "refuse", score: 12 } });

    expect(refused.status).toBe("REFUSED");
    expect(refused.receipt.output).toMatchObject({ decision: "refuse", advanceSompi: "0" });
  });

  it("refuses a supplier off the whitelist even when the model grants", () => {
    const refused = open({ invoice: { supplierSiren: "300000007" } });

    expect(refused.status).toBe("REFUSED");
    expect(refused.receipt.output.decision).toBe("refuse");
    expect(refused.receipt.output.governanceReasons).toContain(
      "Supplier SIREN is not on the whitelist.",
    );
  });

  it("holds an advance above the approval threshold for a human", () => {
    const pending = open({ invoice: LARGE });

    expect(pending.status).toBe("PENDING_APPROVAL");
    expect(pending.receipt.output.advanceSompi).toBe("1800000000000");
  });

  it("starts the receipt chain of the case with a valid first receipt", () => {
    const opened = open();

    expect(DecisionReceipt.parse(opened.receipt)).toEqual(opened.receipt);
    expect(() => assertChained(opened.receipt, null)).not.toThrow();
    expect(opened.previousReceipts).toEqual([]);
    expect(opened.receipt).toMatchObject({ caseId: "case-0001", timestamp: DECIDED_AT });
  });

  it("traces the model, the rules in force, the source and the cost of the decision", () => {
    const { receipt } = open();
    const { model, source, usage } = opinionWith();

    expect(receipt.model).toEqual({ ...model, policyHash: policyHash(policy) });
    expect(receipt.source).toBe(source);
    expect(receipt.usage).toEqual(usage);
    expect(receipt.clientRef).toBe(CLIENT_REF);
  });

  it("is not broken by a field the AI lane adds to its model description", () => {
    const model = { ...opinionWith().model, region: "eu" };

    expect(open({ opinion: { ...opinionWith(), model } }).receipt.model).not.toHaveProperty(
      "region",
    );
  });

  it("commits to the invoice, the document hash and the research, under the salt", () => {
    const opened = open();
    const hashed = {
      invoice: invoiceJson,
      documentHash: sha256Hex(DOCUMENT_TEXT),
      research: researchJson,
    };

    expect(opened.inputs.salt).toBe(SALT);
    expect(opened.receipt.inputHash).toBe(hashInputs(hashed, SALT));
    expect(hashCaseInputs(opened.invoice, opened.inputs)).toBe(opened.receipt.inputHash);
  });

  it("keeps the hash of the document, never its text, which may name people", () => {
    const opened = open();
    const stored = JSON.stringify(opened, (_key, value: unknown) =>
      typeof value === "bigint" ? value.toString() : value,
    );

    expect(opened.inputs.documentHash).toBe(sha256Hex(DOCUMENT_TEXT));
    expect(stored).not.toContain("Jeanne Martin");
  });

  it.each([
    ["one character of the document", { documentText: `${DOCUMENT_TEXT}!` }],
    ["the amount of the invoice", { invoice: { amount: "1000000000001" } }],
  ])("gives another inputHash when %s changes", (_label, variation) => {
    expect(open(variation).receipt.inputHash).not.toBe(open().receipt.inputHash);
  });
});

describe("decideByHuman", () => {
  const pending = open({ invoice: LARGE });
  const approverRef = hmacRef(HMAC_SECRET, "the approver");
  const DECIDED_LATER = "2026-11-28T11:30:00.000Z";
  const approved = decideByHuman(pending, {
    verdict: "approve",
    approverRef,
    timestamp: DECIDED_LATER,
  });
  const rejected = decideByHuman(pending, {
    verdict: "reject",
    approverRef,
    timestamp: DECIDED_LATER,
  });

  it("approves with a new receipt chained to the one it replaces", () => {
    expect(approved.status).toBe("APPROVED");
    expect(approved.receipt.seq).toBe(2);
    expect(() => assertChained(approved.receipt, pending.receipt)).not.toThrow();
    expect(approved.previousReceipts).toEqual([pending.receipt]);
  });

  it("approves the governed amount, not a new one", () => {
    expect(approved.receipt.output).toMatchObject({
      decision: "grant",
      advanceSompi: "1800000000000",
      supplierAddress: SUPPLIER_ADDRESS,
    });
  });

  it("rejects with a receipt that advances nothing", () => {
    expect(rejected.status).toBe("REFUSED");
    expect(rejected.receipt.seq).toBe(2);
    expect(rejected.receipt.output).toMatchObject({ decision: "refuse", advanceSompi: "0" });
    expect(() => assertChained(rejected.receipt, pending.receipt)).not.toThrow();
  });

  it.each([
    ["Approved", approved],
    ["Rejected", rejected],
  ])("adds who decided, by HMAC reference, after the reasons: %s", (word, decided) => {
    expect(decided.receipt.output.governanceReasons).toEqual([
      ...pending.receipt.output.governanceReasons,
      `${word} by a human approver, ${approverRef}.`,
    ]);
  });

  it("keeps the inputs and the model of the decision it rules on, and bills no token", () => {
    const { inputHash, model, source, clientRef, caseId } = pending.receipt;

    expect(approved.receipt).toMatchObject({ inputHash, model, source, clientRef, caseId });
    expect(approved.receipt.timestamp).toBe(DECIDED_LATER);
    expect(approved.receipt.usage).toEqual({ inputTokens: 0, outputTokens: 0, costMicroUsd: 0 });
    expect(approved.inputs).toEqual(pending.inputs);
    expect(approved.proposal).toEqual(pending.proposal);
  });

  it("leaves the pending case and its receipt untouched", () => {
    expect(pending.status).toBe("PENDING_APPROVAL");
    expect(pending.receipt.seq).toBe(1);
    expect(pending.previousReceipts).toEqual([]);
  });
});
