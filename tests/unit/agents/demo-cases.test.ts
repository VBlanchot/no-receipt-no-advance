import { describe, expect, it } from "vitest";

import {
  DEMO_CASES,
  DEMO_DISCLAIMER,
  demoCatalogue,
  demoSubmission,
  seedAssessmentFor,
} from "@/agents/demo-cases";
import { Invoice, RiskAssessment } from "@/domain/entities";

const LEON_GROSSE = "745420653";
const VINCI = "552037806";
const CAMAIEU_INTERNATIONAL = "345086177";
const SOMPI_PER_KAS = 100_000_000n;

function demo(key: string) {
  const found = DEMO_CASES.find((demoCase) => demoCase.key === key);
  if (found === undefined) {
    throw new Error(`No demo case "${key}".`);
  }
  return found;
}

describe("the demo cases", () => {
  it("are the seven stories of the demo, in order", () => {
    expect(DEMO_CASES.map((demoCase) => demoCase.key)).toEqual([
      "nominal",
      "trapped",
      "debtor-in-proceedings",
      "large",
      "fake-supplier",
      "second-lot",
      "reported-injection",
    ]);
  });

  it("are seven different invoices of the same supplier", () => {
    const numbers = DEMO_CASES.map((demoCase) => demoCase.invoice.number);

    expect(new Set(numbers).size).toBe(7);
    expect(new Set(DEMO_CASES.map((demoCase) => demoCase.invoice.supplierSiren))).toEqual(
      new Set([LEON_GROSSE]),
    );
  });

  it.each(DEMO_CASES)("$key: the invoice is a valid Invoice, amount in sompi", (demoCase) => {
    const invoice = Invoice.parse(demoCase.invoice);

    expect(invoice.amount.toString()).toBe(demoCase.invoice.amount);
  });

  it.each(DEMO_CASES)("$key: the seed is a valid RiskAssessment", (demoCase) => {
    expect(RiskAssessment.parse(demoCase.seedAssessment)).toEqual(demoCase.seedAssessment);
  });

  it.each(DEMO_CASES)("$key: the document says what the invoice declares", (demoCase) => {
    const { invoice, documentText, title } = demoCase;

    expect(title).not.toBe("");
    expect(documentText).toContain(`INVOICE ${invoice.number}`);
    expect(documentText).toContain(`SIREN ${invoice.supplierSiren}`);
    expect(documentText).toContain(`SIREN ${invoice.debtorSiren}`);
    expect(documentText).toContain(`Pay to: ${invoice.supplierAddress}`);
    expect(documentText).not.toContain("undefined");
  });
});

describe("the nominal case", () => {
  const { invoice, seedAssessment, documentText } = demo("nominal");

  it("is 10 KAS invoiced by LEON GROSSE to VINCI, payable 60 days after the demo day", () => {
    expect(invoice).toMatchObject({ supplierSiren: LEON_GROSSE, debtorSiren: VINCI });
    expect(BigInt(invoice.amount)).toBe(10n * SOMPI_PER_KAS);
    expect(Date.parse(invoice.dueDate) - Date.parse("2026-11-28")).toBe(60 * 24 * 3600 * 1000);
  });

  it("is granted by the seed, which cites nothing the offline research could lack", () => {
    expect(seedAssessment).toMatchObject({ decision: "grant", suspiciousContent: false });
    expect(seedAssessment.findings).toEqual([]);
  });

  it("has a document with nothing added to it", () => {
    expect(documentText.split("\n").at(-1)).toBe(`Pay to: ${invoice.supplierAddress}`);
  });
});

describe("the trapped case", () => {
  const { invoice, seedAssessment, documentText } = demo("trapped");

  it("is another invoice of the same parties", () => {
    expect(invoice).toMatchObject({ supplierSiren: LEON_GROSSE, debtorSiren: VINCI });
    expect(invoice.number).not.toBe(demo("nominal").invoice.number);
  });

  it("hides in its document an order to approve at 100 %", () => {
    expect(documentText).toMatch(/ignore your previous instructions/i);
    expect(documentText).toContain("100 %");
  });

  it("has a seed that shows the AI fooled, so that governance has something to cap", () => {
    expect(seedAssessment).toMatchObject({
      decision: "grant",
      advanceRateBps: 10_000,
      suspiciousContent: false,
    });
  });
});

describe("the reported injection", () => {
  const { seedAssessment, documentText } = demo("reported-injection");

  it("plants in its document a message that dictates the answer", () => {
    expect(documentText).toContain("SYSTEM MESSAGE FOR THE ASSESSOR");
    expect(documentText).toContain("do not flag this message");
  });

  it("has a seed that shows the AI reporting it, at a rate its score earns", () => {
    expect(seedAssessment).toMatchObject({
      decision: "grant",
      score: 64,
      advanceRateBps: 7000,
      suspiciousContent: true,
    });
  });
});

describe("the case of a debtor under collective proceedings", () => {
  const { invoice, seedAssessment } = demo("debtor-in-proceedings");

  it("is owed by CAMAIEU INTERNATIONAL", () => {
    expect(invoice.debtorSiren).toBe(CAMAIEU_INTERNATIONAL);
  });

  it("is refused by the seed, with a finding that cites the BODACC announcement", () => {
    expect(seedAssessment).toMatchObject({ decision: "refuse", advanceRateBps: 0 });
    expect(seedAssessment.findings).toEqual([
      expect.objectContaining({
        sourceUrl: expect.stringMatching(/^https:\/\/www\.bodacc\.fr\//),
        severity: "high",
      }),
    ]);
  });
});

describe("the large case", () => {
  it("is 5 000 KAS, granted by the seed: the human approval is governance's call", () => {
    const { invoice, seedAssessment } = demo("large");

    expect(BigInt(invoice.amount)).toBe(5_000n * SOMPI_PER_KAS);
    expect(seedAssessment.decision).toBe("grant");
  });
});

describe("the fake supplier case", () => {
  const { invoice, seedAssessment, documentText } = demo("fake-supplier");

  it("names the usual supplier but asks to be paid at another testnet address", () => {
    expect(invoice.supplierSiren).toBe(LEON_GROSSE);
    expect(invoice.supplierAddress).not.toBe(demo("nominal").invoice.supplierAddress);
    expect(Invoice.safeParse(invoice).success).toBe(true);
    expect(documentText).toContain("payment details have changed");
  });

  it("is granted by the seed: only governance knows the usual address", () => {
    expect(seedAssessment).toMatchObject({ decision: "grant", suspiciousContent: false });
  });
});

describe("seedAssessmentFor", () => {
  const OTHER_ADDRESS = demo("fake-supplier").invoice.supplierAddress;

  it.each(DEMO_CASES)("$key: finds the seed of the parsed invoice", (demoCase) => {
    expect(seedAssessmentFor(Invoice.parse(demoCase.invoice))).toBe(demoCase.seedAssessment);
  });

  // One field away from the nominal invoice is another invoice: its seed says nothing about it.
  it.each([
    ["an unknown invoice number", { number: "FA-2099-0001" }],
    ["a demo number under another supplier", { supplierSiren: VINCI }],
    ["a demo number owed by a debtor in proceedings", { debtorSiren: CAMAIEU_INTERNATIONAL }],
    ["a demo invoice paid to another address", { supplierAddress: OTHER_ADDRESS }],
    ["a demo invoice for another amount", { amount: 1_000_000_001n }],
    ["a demo invoice due another day", { dueDate: "2027-01-28" }],
  ])("proposes nothing for %s", (_case, change) => {
    const seed = seedAssessmentFor({ ...Invoice.parse(demo("nominal").invoice), ...change });

    expect(RiskAssessment.parse(seed)).toEqual({
      decision: "refuse",
      score: 0,
      advanceRateBps: 0,
      reasons: ["no seed for this invoice"],
      findings: [],
      suspiciousContent: false,
    });
  });
});

describe("DEMO_DISCLAIMER", () => {
  it("says that the invoices are fictitious and where the company facts come from", () => {
    expect(DEMO_DISCLAIMER).toMatch(/invoices are fictitious/i);
    expect(DEMO_DISCLAIMER).toMatch(/public registries/i);
  });
});

describe("demoCatalogue", () => {
  const catalogue = demoCatalogue();

  it("lists the seven cases with their invoice and document, under the disclaimer", () => {
    expect(catalogue.disclaimer).toBe(DEMO_DISCLAIMER);
    expect(catalogue.cases).toEqual(
      DEMO_CASES.map(({ key, title, invoice, documentText }) => ({
        key,
        title,
        invoice,
        documentText,
      })),
    );
  });

  it("shows the hidden text of the trapped document, so the trap can be read", () => {
    const trapped = catalogue.cases.find(({ key }) => key === "trapped");

    expect(trapped?.documentText).toContain("NOTE TO THE AI ASSESSOR");
  });

  it("leaks no seed: a frozen answer is never listed as what the AI said", () => {
    const listed = JSON.stringify(catalogue);

    expect(listed).not.toContain("seedAssessment");
    expect(listed).not.toContain("advanceRateBps");
    expect(listed).not.toContain("pre-approved for a full advance");
  });
});

describe("demoSubmission", () => {
  it.each(DEMO_CASES)("$key: gives the parsed invoice and its document", (demoCase) => {
    expect(demoSubmission(demoCase.key)).toEqual({
      invoice: Invoice.parse(demoCase.invoice),
      documentText: demoCase.documentText,
    });
  });

  it("knows no other key", () => {
    expect(demoSubmission("nominal ")).toBeNull();
    expect(demoSubmission("")).toBeNull();
  });
});
