import { expect, test } from "@playwright/test";

test("home page shows the pitch and the active ledger mode", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByRole("heading", { name: "No receipt, no advance" })).toBeVisible();
  await expect(page.getByTestId("ledger-mode")).toHaveText("Ledger: mock · testnet-10");
});
