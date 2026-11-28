// The application stopped and started again on the same database file: what it decided before
// is still on record, and still binds it.
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { receiptHash } from "@/financing-ledger/receipt";
import { buildFinancingService } from "@/infrastructure/composition/financing-service";
import type { Database } from "@/infrastructure/database/database";

import { demoCase, wiringFor } from "../fixtures/composition";
import { databaseFile } from "../fixtures/database";
import { refusal } from "../fixtures/workflow";

const nominal = demoCase("nominal");
/** Test only: the same key on both sides of the restart, as a deploy sets it. */
const ENV = { HMAC_SECRET: "test-only-hmac-secret" };
/** 10 KAS: what the debtor pays for the nominal invoice. */
const INVOICED = 1_000_000_000n;

let file: Awaited<ReturnType<typeof databaseFile>>;
const opened: Database[] = [];

/** A server process starting on the database file: a new service, a new connection. */
async function start() {
  const database = await file.open();
  opened.push(database);
  return buildFinancingService(wiringFor(ENV).wiring, database);
}

/** The process stops: every connection it held is closed. */
function stop(): void {
  opened.splice(0).forEach((database) => database.close());
}

beforeEach(async () => {
  file = await databaseFile();
});

afterEach(stop);

describe("the financing service after a restart", () => {
  it("still has the case, its receipt byte for byte, and still refuses the invoice", async () => {
    const before = await start();
    const submitted = await before.workflow.submit(nominal.invoice, nominal.documentText);
    stop();

    const { workflow } = await start();
    const found = await workflow.getCase(submitted.id);

    expect(found).toEqual(submitted);
    expect(receiptHash(found.receipt)).toBe(receiptHash(submitted.receipt));
    await expect(workflow.submit(nominal.invoice, nominal.documentText)).rejects.toMatchObject(
      refusal("DOUBLE_FINANCING"),
    );
  });

  it("pays, then settles, an advance whose funds were locked before each restart", async () => {
    const first = await start();
    const { id } = await first.workflow.submit(nominal.invoice, nominal.documentText);
    stop();
    const advanced = await (await start()).workflow.advance(id);
    stop();

    const { workflow, ledger } = await start();
    const repaid = await workflow.repay(id, INVOICED);

    expect(repaid).toMatchObject({ status: "REPAID", txids: advanced.txids });
    expect(await ledger.readAnchor(advanced.txids.advance ?? "")).toMatchObject({
      receiptHash: receiptHash(advanced.receipt),
    });
    await expect(workflow.advance(id)).rejects.toMatchObject(refusal("INVALID_TRANSITION"));
  });
});
