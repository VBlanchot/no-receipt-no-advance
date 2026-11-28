// The human rejection in the guided demo, in a real browser, on the offline mock ledger. A held
// case is decided once and its invoice can be financed once per server, and demo.spec.ts approves
// the large invoice on its own: to reject it, this file has a server of its own
// (playwright.config.ts).
import { expect, test } from "@playwright/test";

test("stops the large invoice when the human rejects it: nothing is left to pay", async ({
  page,
}) => {
  await page.goto("/demo");
  await page.getByRole("button", { name: /FA-2026-0045/ }).click();
  await page.getByRole("button", { name: "Ask the AI for a decision" }).click();
  await expect(page.getByTestId("case-status")).toContainText("PENDING_APPROVAL");

  await page.getByRole("button", { name: "Reject", exact: true }).click();

  // The rejection is a second receipt, chained to the one that held the case, and it grants nothing.
  await expect(page.getByTestId("case-status")).toContainText("REFUSED");
  await expect(page.getByTestId("governed-decision")).toContainText("refuse");
  await expect(page.getByTestId("receipt-seq")).toHaveText("seq 2");
  await expect(page.getByTestId("receipt-chain").getByRole("listitem")).toHaveCount(2);
  await expect(page.getByTestId("receipt-json")).toContainText('"advanceSompi": "0"');

  // No button to pay, and none to decide again.
  await expect(page.getByTestId("no-advance")).toContainText("the decision in force is a refusal");
  await expect(page.getByRole("button", { name: /pay the advance/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Approve/ })).toHaveCount(0);
  await expect(page.getByTestId("step-6")).toContainText("Appears once the advance was paid");
});
