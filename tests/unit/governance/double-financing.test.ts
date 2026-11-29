import { describe, expect, it } from "vitest";

import { Invoice } from "@/domain/entities";
import { sha256Hex } from "@/financing-ledger/receipt";
import { invoiceId } from "@/governance/double-financing";

import { invoiceJson } from "../../fixtures/batipro";

const invoice = (patch: Record<string, unknown> = {}) =>
  Invoice.parse({ ...invoiceJson, ...patch });

const OTHER_INVOICES: [string, Record<string, unknown>][] = [
  ["another number", { number: "FA-2026-0043" }],
  ["another supplier", { supplierSiren: "300000007" }],
  ["another debtor", { debtorSiren: "400000006" }],
];

describe("invoiceId", () => {
  it("is the SHA-256 of the canonical JSON of the three fields, so anyone can recompute it", () => {
    const preimage =
      '{"debtorSiren":"200000008","number":"FA-2026-0042","supplierSiren":"100000009"}';

    expect(invoiceId(invoice())).toBe(sha256Hex(preimage));
  });

  it("does not move when the amount, the due date or the address change", () => {
    const resubmitted = invoice({
      amount: "1",
      dueDate: "2027-06-30",
      supplierAddress: "kaspatest:qqfraudster7ulu4c25dh7fzec9zjyrmlhnkz",
    });

    expect(invoiceId(resubmitted)).toBe(invoiceId(invoice()));
  });

  it.each(OTHER_INVOICES)("differs for %s", (_label, patch) => {
    expect(invoiceId(invoice(patch))).not.toBe(invoiceId(invoice()));
  });

  it("differs when supplier and debtor swap roles", () => {
    const swapped = invoice({
      supplierSiren: invoiceJson.debtorSiren,
      debtorSiren: invoiceJson.supplierSiren,
    });

    expect(invoiceId(swapped)).not.toBe(invoiceId(invoice()));
  });

  it.each([
    [
      "characters slide from one field to the next",
      { supplierSiren: "ab", number: "c", debtorSiren: "d" },
      { supplierSiren: "a", number: "bc", debtorSiren: "d" },
    ],
    [
      "a number imitates the end of its field",
      { supplierSiren: "a", number: 'b","supplierSiren":"c', debtorSiren: "d" },
      { supplierSiren: "c", number: "b", debtorSiren: "d" },
    ],
  ])("cannot collide when %s", (_label, left, right) => {
    expect(invoiceId(left)).not.toBe(invoiceId(right));
  });
});
