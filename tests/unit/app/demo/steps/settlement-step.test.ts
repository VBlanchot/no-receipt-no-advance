// The settlement step as it renders a repaid case, on each ledger: what the page says the
// repayment transaction is.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { POST as repayRoute } from "@/app/api/cases/[id]/repay/route";
import type { CaseJson } from "@/app/demo/demo-api";
import { SettlementStep } from "@/app/demo/steps/settlement-step";

import { call, offlineApi } from "../../../../fixtures/api";
import { advanced } from "../../../../fixtures/api-lifecycle";

offlineApi();

const OFF_CHAIN =
  "On the Kaspa ledger the debtor pays the financier off chain. The repayment transaction is " +
  "the financier&#x27;s wallet sending the supplier its balance: no script enforces the split.";

/** The nominal case, repaid in full, as the repay route answers it on the mock ledger. */
async function repaidView(): Promise<CaseJson> {
  const id = await advanced("nominal");
  const body = { paidSompi: "1000000000" };
  return (await call<CaseJson>(repayRoute, { params: { id }, body })).body;
}

function rendered(view: CaseJson): string {
  const demo = {
    picked: "nominal",
    view,
    busy: null,
    refusal: null,
    pick: vi.fn(),
    send: vi.fn(),
    resetData: vi.fn(),
  };
  return renderToStaticMarkup(SettlementStep({ view, demo }));
}

describe("SettlementStep", () => {
  it("shows the split of a mock repayment with no link and no word about a chain", async () => {
    const view = await repaidView();

    const page = rendered(view);

    expect(page).toContain(view.txids.repayment);
    expect(page).not.toContain("<a ");
    expect(page).not.toContain("off chain");
  });

  it("says on the Kaspa ledger that only the supplier's balance is on chain, unenforced", async () => {
    const view = await repaidView();
    const onKaspa: CaseJson = { ...view, ledger: { ...view.ledger, mode: "kaspa" } };

    const page = rendered(onKaspa);

    expect(page).toContain(OFF_CHAIN);
    expect(page).toContain(`${view.txids.repayment}</a>`);
  });
});
