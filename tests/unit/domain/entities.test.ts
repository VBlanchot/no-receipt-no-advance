import { describe, expect, it } from "vitest";

import {
  CaseInputs,
  CurrentReceipt,
  DecisionReceipt,
  Escrow,
  FinancingCase,
  Invoice,
  ResearchTrace,
  RiskAssessment,
  Sompi,
} from "@/domain/entities";

import {
  assessmentJson,
  escrowJson,
  invoiceJson,
  receiptJson,
  receiptV1Json,
  researchJson,
  TXID,
} from "../../fixtures/batipro";

const accepts = (schema: { safeParse: (value: unknown) => { success: boolean } }, value: unknown) =>
  schema.safeParse(value).success;

describe("Sompi", () => {
  it("keeps a bigint already in memory", () => {
    expect(Sompi.parse(1n)).toBe(1n);
  });

  it("reads a decimal string beyond the safe integer range without losing a sompi", () => {
    expect(Sompi.parse("2870000000000000001")).toBe(2870000000000000001n);
  });

  it.each([0n, -1n, "0", "-5", "1.5", "1e3", "0x10", "", " 12", "012", 1.5, 10, true, null])(
    "refuses %s",
    (value) => expect(accepts(Sompi, value)).toBe(false),
  );
});

describe("Invoice", () => {
  it("accepts the BatiPro invoice to GrandGroupe and holds the amount as bigint sompi", () => {
    expect(Invoice.parse(invoiceJson)).toEqual({ ...invoiceJson, amount: 1_000_000_000_000n });
  });

  it.each(["-1000", "0", "1000.5"])("refuses the amount %s", (amount) =>
    expect(accepts(Invoice, { ...invoiceJson, amount })).toBe(false),
  );

  it.each(["12345678", "1234567890", "12345678A", ""])("refuses the SIREN %s", (siren) => {
    expect(accepts(Invoice, { ...invoiceJson, supplierSiren: siren })).toBe(false);
    expect(accepts(Invoice, { ...invoiceJson, debtorSiren: siren })).toBe(false);
  });

  it("refuses an empty supplier address", () => {
    expect(accepts(Invoice, { ...invoiceJson, supplierAddress: "" })).toBe(false);
  });

  it("refuses a mainnet supplier address", () => {
    expect(
      accepts(Invoice, { ...invoiceJson, supplierAddress: "kaspa:qpbatipro7ulu4c25dh7fzec9" }),
    ).toBe(false);
  });

  it("refuses an empty invoice number and an impossible due date", () => {
    expect(accepts(Invoice, { ...invoiceJson, number: "" })).toBe(false);
    expect(accepts(Invoice, { ...invoiceJson, dueDate: "2027-02-30" })).toBe(false);
  });
});

describe("RiskAssessment", () => {
  it("accepts a sourced proposal", () => {
    expect(RiskAssessment.parse(assessmentJson)).toEqual(assessmentJson);
  });

  it.each([-1, 101, 50.5])("refuses the score %s", (score) =>
    expect(accepts(RiskAssessment, { ...assessmentJson, score })).toBe(false),
  );

  it.each([-1, 10001, 9000.5])("refuses the advance rate %s bps", (advanceRateBps) =>
    expect(accepts(RiskAssessment, { ...assessmentJson, advanceRateBps })).toBe(false),
  );

  it.each([
    ["eleven reasons", Array.from({ length: 11 }, () => "A reason.")],
    ["a reason of 401 characters", ["x".repeat(401)]],
  ])("refuses %s: an answer padded with text is not carried to a receipt", (_label, reasons) =>
    expect(accepts(RiskAssessment, { ...assessmentJson, reasons })).toBe(false),
  );

  it("refuses a decision outside grant and refuse", () => {
    expect(accepts(RiskAssessment, { ...assessmentJson, decision: "approve" })).toBe(false);
  });

  it.each([
    ["a source that is not a web page", { sourceUrl: "javascript:alert(1)" }],
    ["an unknown severity", { severity: "fatal" }],
    ["an empty fact", { fact: "" }],
  ])("refuses a finding with %s", (_label, patch) => {
    expect(
      accepts(RiskAssessment, {
        ...assessmentJson,
        findings: [{ ...assessmentJson.findings[0], ...patch }],
      }),
    ).toBe(false);
  });

  it("refuses a proposal that does not say whether the content looked suspicious", () => {
    const silent = { ...assessmentJson, suspiciousContent: undefined };

    expect(accepts(RiskAssessment, silent)).toBe(false);
  });
});

describe("ResearchTrace", () => {
  it("accepts a cached Vane search", () => {
    expect(ResearchTrace.parse(researchJson)).toEqual(researchJson);
  });

  it.each([
    ["another engine", { engine: "google" }],
    ["an unknown mode", { mode: "offline" }],
    ["a truncated sources hash", { sourcesHash: "abcd" }],
  ])("refuses %s", (_label, patch) =>
    expect(accepts(ResearchTrace, { ...researchJson, ...patch })).toBe(false),
  );
});

describe("DecisionReceipt", () => {
  it("accepts the BatiPro receipt and leaves it JSON-native, ready to be canonicalised", () => {
    const receipt = DecisionReceipt.parse(receiptJson);

    expect(receipt).toEqual(receiptJson);
    expect(JSON.parse(JSON.stringify(receipt))).toEqual(receiptJson);
  });

  it("still reads an nrna/1 receipt, so the receipts anchored before keep verifying", () => {
    expect(DecisionReceipt.parse(receiptV1Json)).toEqual(receiptV1Json);
  });

  it("issues only nrna/2: CurrentReceipt refuses the version it replaced", () => {
    expect(accepts(CurrentReceipt, receiptV1Json)).toBe(false);
    expect(accepts(CurrentReceipt, receiptJson)).toBe(true);
  });

  it("accepts a refusal that advances nothing", () => {
    const output = { ...receiptJson.output, decision: "refuse", advanceSompi: "0" };

    expect(DecisionReceipt.parse({ ...receiptJson, output }).output.advanceSompi).toBe("0");
  });

  it.each([
    ["another schema version", { schema: "nrna/3" }],
    ["the reasons of nrna/1 under nrna/2", { output: receiptV1Json.output }],
    ["the reasons of nrna/2 under nrna/1", { schema: "nrna/1" }],
    [
      "more than ten model reasons",
      {
        output: {
          ...receiptJson.output,
          modelReasons: Array.from({ length: 11 }, () => "A reason."),
        },
      },
    ],
    [
      "a model reason over 400 characters",
      { output: { ...receiptJson.output, modelReasons: ["x".repeat(401)] } },
    ],
    [
      "a receipt with no governance reason",
      { output: { ...receiptJson.output, governanceReasons: [] } },
    ],
    ["a client name in clear", { clientRef: "BatiPro SAS" }],
    ["an untraced source", { source: "cache" }],
    ["a negative sequence number", { seq: -1 }],
    ["a previous hash that is not 32 bytes", { prevReceiptHash: "00" }],
    ["a timestamp without a time zone", { timestamp: "2026-11-28T10:00:00" }],
    ["a field the hash would not cover", { research: researchJson }],
  ])("refuses %s", (_label, patch) =>
    expect(accepts(DecisionReceipt, { ...receiptJson, ...patch })).toBe(false),
  );

  it.each(["900000000000.5", "-1", "9e11", ""])("refuses the advance %s", (advanceSompi) =>
    expect(
      accepts(DecisionReceipt, { ...receiptJson, output: { ...receiptJson.output, advanceSompi } }),
    ).toBe(false),
  );

  it("refuses an advance given as a number instead of a decimal string", () => {
    const output = { ...receiptJson.output, advanceSompi: 900000000000 };

    expect(accepts(DecisionReceipt, { ...receiptJson, output })).toBe(false);
  });

  it.each([
    ["fractional tokens", { inputTokens: 1.5 }],
    ["negative tokens", { outputTokens: -1 }],
    ["a cost in fractional micro-dollars", { costMicroUsd: 0.012 }],
  ])("refuses usage with %s", (_label, patch) =>
    expect(
      accepts(DecisionReceipt, { ...receiptJson, usage: { ...receiptJson.usage, ...patch } }),
    ).toBe(false),
  );

  it("refuses a model without a provider", () => {
    expect(
      accepts(DecisionReceipt, { ...receiptJson, model: { ...receiptJson.model, provider: "" } }),
    ).toBe(false);
  });
});

describe("Escrow", () => {
  it("accepts a covenant escrow and holds the amount as bigint sompi", () => {
    expect(Escrow.parse(escrowJson)).toEqual({ ...escrowJson, amount: 900_000_000_000n });
  });

  it.each([
    ["a mode that is neither covenant nor payload", { mode: "signature" }],
    ["an empty address", { address: "" }],
    ["a zero amount", { amount: "0" }],
    ["a lock txid that is not 32 bytes", { lockTxid: "abc" }],
    ["a deadline without a time", { deadline: "2027-01-27" }],
  ])("refuses %s", (_label, patch) =>
    expect(accepts(Escrow, { ...escrowJson, ...patch })).toBe(false),
  );
});

describe("CaseInputs", () => {
  const inputsJson = {
    documentHash: "ef".repeat(32),
    research: researchJson,
    salt: "000102030405060708090a0b0c0d0e0f",
  };

  it("accepts the document hash, the research trace and the salt of a decision", () => {
    expect(CaseInputs.parse(inputsJson)).toEqual(inputsJson);
  });

  it.each([
    ["a salt shorter than 16 bytes", { salt: "00".repeat(15) }],
    ["a salt that is not lower-case hex", { salt: "AB".repeat(16) }],
    ["the document itself instead of its hash", { documentHash: "Invoice FA-2026-0042" }],
    ["no research trace", { research: undefined }],
  ])("refuses %s", (_label, patch) =>
    expect(accepts(CaseInputs, { ...inputsJson, ...patch })).toBe(false),
  );
});

describe("FinancingCase", () => {
  const scored = { id: "case-0001", invoice: invoiceJson, status: "SCORED", txids: {} };
  const inputs = { documentHash: "ef".repeat(32), research: researchJson, salt: "00".repeat(16) };

  it("accepts a freshly scored case with no receipt, escrow or transaction yet", () => {
    expect(FinancingCase.parse(scored).invoice.amount).toBe(1_000_000_000_000n);
  });

  it("accepts an advanced case carrying its receipt, escrow and advance txid", () => {
    const advanced = FinancingCase.parse({
      ...scored,
      status: "ADVANCED",
      receipt: receiptJson,
      escrow: escrowJson,
      txids: { advance: TXID },
    });

    expect(advanced.escrow?.mode).toBe("covenant");
    expect(advanced.txids.advance).toBe(TXID);
  });

  it("starts with no replaced receipt", () => {
    expect(FinancingCase.parse(scored).previousReceipts).toEqual([]);
  });

  it("keeps the receipts a human decision replaced, and the inputs to recompute inputHash", () => {
    const approved = FinancingCase.parse({
      ...scored,
      status: "APPROVED",
      receipt: { ...receiptJson, seq: 2, prevReceiptHash: "ab".repeat(32) },
      previousReceipts: [receiptJson],
      inputs,
    });

    expect(approved.previousReceipts.map((receipt) => receipt.seq)).toEqual([1]);
    expect(approved.receipt?.seq).toBe(2);
    expect(approved.inputs).toEqual(inputs);
  });

  it("keeps how a repayment was split, down to a supplier balance of zero", () => {
    const repayment = { financierSompi: 920_000_000_000n, supplierSompi: 0n };
    const repaid = { ...scored, status: "REPAID", repayment };

    expect(FinancingCase.parse(repaid).repayment).toEqual(repayment);
    // As the case store reads it back: a decimal string, never a float.
    expect(
      FinancingCase.parse({
        ...repaid,
        repayment: { financierSompi: "920000000000", supplierSompi: "0" },
      }).repayment,
    ).toEqual(repayment);
    expect(
      accepts(FinancingCase, { ...repaid, repayment: { ...repayment, supplierSompi: -1n } }),
    ).toBe(false);
  });

  it("keeps the proposal of the model, and refuses one that is not an assessment", () => {
    const proposed = FinancingCase.parse({ ...scored, proposal: assessmentJson });

    expect(proposed.proposal?.advanceRateBps).toBe(9000);
    expect(accepts(FinancingCase, { ...scored, proposal: { ...assessmentJson, score: 101 } })).toBe(
      false,
    );
  });

  it("refuses a replaced receipt that is not a receipt", () => {
    const padded = { ...receiptJson, note: "approved by phone" };

    expect(accepts(FinancingCase, { ...scored, previousReceipts: [padded] })).toBe(false);
  });

  it("refuses a status outside the lifecycle", () => {
    expect(accepts(FinancingCase, { ...scored, status: "PAID" })).toBe(false);
  });

  it("refuses a case whose invoice amount is a float", () => {
    expect(accepts(FinancingCase, { ...scored, invoice: { ...invoiceJson, amount: 1000.5 } })).toBe(
      false,
    );
  });

  it("refuses a txid that is not 32 bytes", () => {
    expect(accepts(FinancingCase, { ...scored, txids: { advance: "abc" } })).toBe(false);
  });
});
