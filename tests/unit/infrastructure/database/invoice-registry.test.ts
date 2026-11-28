import { afterEach, describe, expect, it } from "vitest";

import { Invoice } from "@/domain/entities";
import { invoiceId } from "@/governance/double-financing";
import { SqlInvoiceRegistry } from "@/infrastructure/database/invoice-registry";

import { invoiceJson } from "../../../fixtures/batipro";
import { databaseFile, memoryDatabase } from "../../../fixtures/database";

const invoice = (patch: Record<string, unknown> = {}) =>
  Invoice.parse({ ...invoiceJson, ...patch });

/** The coded refusal the API answers with, not a crash. */
const DOUBLE_FINANCING = expect.objectContaining({ name: "Refusal", code: "DOUBLE_FINANCING" });

const OTHER_INVOICES: [string, Record<string, unknown>][] = [
  ["another number", { number: "FA-2026-0043" }],
  ["another supplier", { supplierSiren: "300000007" }],
  ["another debtor", { debtorSiren: "400000006" }],
];

const registry = async () => new SqlInvoiceRegistry(await memoryDatabase());

describe("SqlInvoiceRegistry", () => {
  it("accepts an invoice the first time and returns its id", async () => {
    expect(await (await registry()).register(invoice())).toBe(invoiceId(invoice()));
  });

  it("refuses the same invoice a second time, naming it", async () => {
    const invoices = await registry();
    const id = await invoices.register(invoice());

    await expect(invoices.register(invoice())).rejects.toMatchObject({
      code: "DOUBLE_FINANCING",
      message: `Double financing refused: invoice ${id} is already registered.`,
    });
  });

  it("refuses the same invoice resubmitted with another amount and another address", async () => {
    const invoices = await registry();
    await invoices.register(invoice());
    const resubmitted = invoice({
      amount: "500000000000",
      supplierAddress: "kaspatest:qqfraudster7ulu4c25dh7fzec9zjyrmlhnkz",
    });

    await expect(invoices.register(resubmitted)).rejects.toEqual(DOUBLE_FINANCING);
  });

  it.each(OTHER_INVOICES)("accepts %s after the first invoice", async (_label, patch) => {
    const invoices = await registry();
    await invoices.register(invoice());

    expect(await invoices.register(invoice(patch))).toBe(invoiceId(invoice(patch)));
  });

  it("lets only one of two simultaneous submissions of an invoice through", async () => {
    const invoices = await registry();

    const outcomes = await Promise.allSettled([
      invoices.register(invoice()),
      invoices.register(invoice()),
    ]);

    expect(outcomes.map(({ status }) => status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(outcomes.find(({ status }) => status === "rejected")).toMatchObject({
      reason: DOUBLE_FINANCING,
    });
  });

  it("accepts again an invoice that was released because its case never opened", async () => {
    const invoices = await registry();
    const id = await invoices.register(invoice());

    await invoices.release(id);

    expect(await invoices.register(invoice())).toBe(id);
    await expect(invoices.register(invoice())).rejects.toEqual(DOUBLE_FINANCING);
  });

  it("releases one invoice only", async () => {
    const invoices = await registry();
    await invoices.register(invoice());
    const other = await invoices.register(invoice({ number: "FA-2026-0043" }));

    await invoices.release(other);

    await expect(invoices.register(invoice())).rejects.toEqual(DOUBLE_FINANCING);
  });

  it("shares nothing between two databases", async () => {
    await (await registry()).register(invoice());

    expect(await (await registry()).register(invoice())).toBe(invoiceId(invoice()));
  });
});

describe("SqlInvoiceRegistry on a database file", () => {
  let file: Awaited<ReturnType<typeof databaseFile>>;
  const clients: { close: () => void }[] = [];

  async function instance() {
    const database = await file.open();
    clients.push(database);
    return new SqlInvoiceRegistry(database);
  }

  afterEach(async () => {
    clients.splice(0).forEach((client) => client.close());
    await file.remove();
  });

  it("still refuses an invoice after a restart", async () => {
    file = await databaseFile();
    await (await instance()).register(invoice());
    clients.splice(0).forEach((client) => client.close());

    await expect((await instance()).register(invoice())).rejects.toEqual(DOUBLE_FINANCING);
  });

  it("lets one of two instances through when both register the same invoice at once", async () => {
    file = await databaseFile();
    const [one, other] = [await instance(), await instance()];

    const outcomes = await Promise.allSettled([one.register(invoice()), other.register(invoice())]);

    expect(outcomes.filter(({ status }) => status === "fulfilled")).toHaveLength(1);
  });
});
