import { describe, expect, it } from "vitest";

import { Invoice } from "@/domain/entities";
import { sha256Hex } from "@/financing-ledger/receipt";
import { invoiceId, InvoiceRegistry } from "@/governance/double-financing";

import { invoiceJson } from "../../fixtures/batipro";

const invoice = (patch: Record<string, unknown> = {}) =>
  Invoice.parse({ ...invoiceJson, ...patch });

/** The coded refusal the API answers with, not a crash. */
const DOUBLE_FINANCING = expect.objectContaining({ name: "Refusal", code: "DOUBLE_FINANCING" });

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

describe("InvoiceRegistry", () => {
  it("accepts an invoice the first time and returns its id", () => {
    expect(new InvoiceRegistry().register(invoice())).toBe(invoiceId(invoice()));
  });

  it("refuses the same invoice a second time, naming it", () => {
    const registry = new InvoiceRegistry();
    const id = registry.register(invoice());

    expect(() => registry.register(invoice())).toThrow(
      expect.objectContaining({
        code: "DOUBLE_FINANCING",
        message: `Double financing refused: invoice ${id} is already registered.`,
      }),
    );
  });

  it("refuses the same invoice resubmitted with another amount and another address", () => {
    const registry = new InvoiceRegistry();
    registry.register(invoice());
    const resubmitted = invoice({
      amount: "500000000000",
      supplierAddress: "kaspatest:qqfraudster7ulu4c25dh7fzec9zjyrmlhnkz",
    });

    expect(() => registry.register(resubmitted)).toThrow(DOUBLE_FINANCING);
  });

  it.each(OTHER_INVOICES)("accepts %s after the first invoice", (_label, patch) => {
    const registry = new InvoiceRegistry();
    registry.register(invoice());

    expect(registry.register(invoice(patch))).toBe(invoiceId(invoice(patch)));
  });

  it("still refuses the first invoice after others were registered", () => {
    const registry = new InvoiceRegistry();
    registry.register(invoice());
    registry.register(invoice({ number: "FA-2026-0043" }));

    expect(() => registry.register(invoice())).toThrow(DOUBLE_FINANCING);
  });

  it("accepts again an invoice that was released because its case never opened", () => {
    const registry = new InvoiceRegistry();
    const id = registry.register(invoice());

    registry.release(id);

    expect(registry.register(invoice())).toBe(id);
    expect(() => registry.register(invoice())).toThrow(DOUBLE_FINANCING);
  });

  it("releases one invoice only", () => {
    const registry = new InvoiceRegistry();
    registry.register(invoice());
    const other = registry.register(invoice({ number: "FA-2026-0043" }));

    registry.release(other);

    expect(() => registry.register(invoice())).toThrow(DOUBLE_FINANCING);
  });

  it("shares nothing between two registries", () => {
    new InvoiceRegistry().register(invoice());

    expect(new InvoiceRegistry().register(invoice())).toBe(invoiceId(invoice()));
  });
});
