// The plain sentences of the demo, read from real cases the API answers on the mock ledger: each
// one must restate the case, never contradict it, and never claim Kaspa enforces a mock escrow.
import { describe, expect, it } from "vitest";

import { POST as repayRoute } from "@/app/api/cases/[id]/repay/route";
import type { CaseJson } from "@/app/demo/demo-api";
import {
  advanceHeadline,
  aiHeadline,
  receiptHeadline,
  rulesHeadline,
  settlementHeadline,
} from "@/app/demo/headlines";

import { call, offlineApi } from "../../../fixtures/api";
import { advanced, read, submit } from "../../../fixtures/api-lifecycle";

offlineApi();

async function submitted(demoCase: string): Promise<CaseJson> {
  return (await submit(demoCase)).body as unknown as CaseJson;
}

async function viewOf(id: string): Promise<CaseJson> {
  return (await read(id)).body as unknown as CaseJson;
}

describe("aiHeadline", () => {
  it("says what the model suggests and that it only suggests", async () => {
    const view = await submitted("nominal");

    expect(aiHeadline(view)).toBe(
      "The AI suggests financing this invoice: score 82/100, advance of 90 %. It only suggests.",
    );
  });

  it("says the model suggests a refusal when it does", async () => {
    const view = await submitted("debtor-in-proceedings");

    expect(aiHeadline(view)).toContain("refusing this invoice");
  });
});

describe("rulesHeadline", () => {
  it("states the granted amount of an approved case", async () => {
    const view = await submitted("nominal");

    expect(rulesHeadline(view)).toBe("The rules grant 9 KAS, whatever the AI asked for.");
  });

  it("states why a steered invoice is held, not the cap that lowered it", async () => {
    const view = await submitted("trapped");

    expect(view.status).toBe("PENDING_APPROVAL");
    expect(rulesHeadline(view)).toMatch(/^The rules hold the case for a human\. Input screen:/);
    expect(rulesHeadline(view)).not.toContain("capped");
  });

  it("states the threshold as the reason a large invoice is held", async () => {
    const view = await submitted("large");

    expect(rulesHeadline(view)).toContain("human approval threshold");
  });

  it("states the refusal and its first reason", async () => {
    const view = await submitted("debtor-in-proceedings");

    expect(rulesHeadline(view)).toMatch(/^The rules refuse the advance\. \S/);
  });
});

describe("receiptHeadline", () => {
  it("quotes the start of the last receipt's hash", async () => {
    const view = await submitted("nominal");
    const hash = view.receipts.at(-1)?.hash ?? "";

    expect(receiptHeadline(view)).toContain(`fingerprint ${hash.slice(0, 8)}…`);
  });
});

describe("advanceHeadline", () => {
  it("says nothing is locked while the case waits for a human", async () => {
    const view = await submitted("trapped");

    expect(advanceHeadline(view)).toMatch(/^Nothing is locked yet\. Once confirmed:/);
  });

  it("says nothing is locked when the advance is refused", async () => {
    const view = await submitted("debtor-in-proceedings");

    expect(advanceHeadline(view)).toBe("Nothing is locked: no advance was granted.");
  });

  it("never says the network enforces a mock escrow (rule 7)", async () => {
    const view = await viewOf(await advanced("nominal"));

    expect(view.ledger.escrowMode).toBe("payload");
    expect(advanceHeadline(view)).toContain("simulated ledger");
    expect(advanceHeadline(view)).not.toContain("The network itself only lets");
  });

  it("says the network enforces amount and recipient on a covenant escrow", async () => {
    const view = await viewOf(await advanced("nominal"));
    const covenant = { ...view, ledger: { ...view.ledger, escrowMode: "covenant" as const } };

    expect(advanceHeadline(covenant)).toBe(
      "Kaspa locks 9 KAS at an address built from that fingerprint. The network itself only " +
        "lets it go to the supplier's usual address, for that exact amount.",
    );
  });
});

describe("settlementHeadline", () => {
  it("waits for the debtor while the advance is out", async () => {
    const view = await viewOf(await advanced("nominal"));

    expect(settlementHeadline(view)).toContain("The debtor pays at the due date");
  });

  it("states the split once the debtor paid", async () => {
    const id = await advanced("nominal");
    const body = { paidSompi: "1000000000" };
    const view = (await call<CaseJson>(repayRoute, { params: { id }, body })).body;

    expect(settlementHeadline(view)).toBe(
      "The debtor paid 10 KAS: 9.2 KAS to the financier, 0.8 KAS to the supplier.",
    );
  });

  it("states that an expired escrow went back to the financier", async () => {
    const view = await viewOf(await advanced("nominal"));

    expect(settlementHeadline({ ...view, status: "EXPIRED" })).toContain(
      "went back to the financier",
    );
  });
});
