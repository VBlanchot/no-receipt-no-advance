// The guided demo as a visitor walks it, in a real browser, on the offline mock ledger. Each demo
// invoice can be financed once per server, so every spec file keeps to its own demo cases: this
// one uses "nominal".
import { expect, type Page, test } from "@playwright/test";

/** Picks a demo invoice by the number written on its card. */
async function pick(page: Page, invoiceNumber: string) {
  await page.goto("/demo");
  await page.getByRole("button", { name: new RegExp(invoiceNumber) }).click();
}

test("lists the whole lifecycle and the ledger before any case is opened", async ({ page }) => {
  await page.goto("/demo");

  await expect(page.getByRole("heading", { name: "Guided demo" })).toBeVisible();
  await expect(page.getByTestId("ledger-mode")).toContainText("mock");
  await expect(page.getByTestId("ledger-mode")).toContainText("simulated ledger");
  await expect(page.getByRole("button", { name: /FA-2026-/ })).toHaveCount(5);
  await expect(page.getByTestId("step-1")).toContainText("Pick one of the demo invoices");
  await expect(page.getByTestId("step-6")).toContainText("Repayment or expiry");
});

test("walks the nominal invoice from its document to the repayment split", async ({ page }) => {
  await pick(page, "FA-2026-0042");

  // 1. The invoice, in KAS and to the sompi, with its disclaimer.
  await expect(page.getByTestId("invoice-amount")).toContainText("10 KAS");
  await expect(page.getByTestId("invoice-amount")).toContainText("1,000,000,000 sompi");
  await expect(page.getByTestId("disclaimer")).toContainText("fictitious");
  await expect(page.getByTestId("document-text")).toContainText("INVOICE FA-2026-0042");

  // 2. The decision, with every mode in sight (rule 7).
  await page.getByRole("button", { name: "Ask the AI for a decision" }).click();
  await expect(page.getByTestId("ai-score")).toHaveText("82");
  await expect(page.getByTestId("ledger-mode")).toContainText("mock");
  await expect(page.getByTestId("escrow-mode")).toContainText("payload");
  await expect(page.getByTestId("decision-source")).toContainText("seed");
  await expect(page.getByTestId("frozen-answer")).toBeVisible();
  await expect(page.getByTestId("research-mode")).toContainText("cache");
  await expect(page.getByTestId("ai-cost")).toContainText("$0");
  await expect(page.getByTestId("findings").getByRole("link")).toHaveAttribute(
    "href",
    "https://recherche-entreprises.api.gouv.fr/search?q=552037806",
  );

  // 3 and 4. What the code allows, and the receipt that says so.
  await expect(page.getByTestId("rate-cap")).toHaveText("at most 90 %");
  await expect(page.getByTestId("granted-advance")).toContainText("9 KAS");
  await expect(page.getByTestId("case-status")).toContainText("APPROVED");
  await expect(page.getByTestId("receipt-json")).toContainText('"advanceSompi": "900000000"');
  await expect(page.getByTestId("receipt-hash")).toHaveText(/^[0-9a-f]{64}$/);
  await expect(page.getByTestId("receipt-download")).toHaveAttribute(
    "download",
    /^receipt-case-[0-9a-f]{16}-seq1\.json$/,
  );

  // 5. The advance: 90 % of the invoice, on a ledger that is named for what it is.
  await page.getByRole("button", { name: "Lock the funds and pay the advance" }).click();
  await expect(page.getByTestId("advance-paid")).toContainText("9 KAS");
  await expect(page.getByTestId("advance-paid")).toContainText("90 % of the invoice");
  await expect(page.getByTestId("advance-ledger")).toContainText("mock");
  await expect(page.getByTestId("advance-escrow-mode")).toContainText("payload");
  await expect(page.getByTestId("escrow-address")).toContainText("kaspatest:mockescrow");
  await expect(page.getByTestId("simulated-ledger")).toContainText(
    "Simulated ledger, no chain transaction",
  );
  // A simulated transaction leads nowhere: no link to the testnet indexer.
  await expect(page.getByTestId("advance-txid")).toHaveText(/^[0-9a-f]{64}$/);
  await expect(page.getByTestId("advance-txid").getByRole("link")).toHaveCount(0);

  // 6. An expiry is refused with its reason, then the debtor pays and the split is shown.
  await page.getByRole("button", { name: "Try to expire the escrow now" }).click();
  await expect(page.getByTestId("refusal")).toContainText("Cannot expire case");
  await expect(page.getByTestId("case-status")).toContainText("ADVANCED");

  await page.getByRole("button", { name: /The debtor pays the invoice \(10 KAS\)/ }).click();
  await expect(page.getByTestId("split-financier")).toContainText("9.2 KAS");
  await expect(page.getByTestId("split-financier")).toContainText("920,000,000 sompi");
  await expect(page.getByTestId("split-supplier")).toContainText("0.8 KAS");
  await expect(page.getByTestId("split-supplier")).toContainText("80,000,000 sompi");
  await expect(page.getByTestId("case-status")).toContainText("REPAID");
  await expect(page.getByTestId("ledger-mode")).toContainText("mock");
  await expect(page.getByTestId("escrow-mode")).toContainText("payload");
});
