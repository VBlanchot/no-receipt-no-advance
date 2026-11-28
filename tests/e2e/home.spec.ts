import { expect, test } from "@playwright/test";

test("home page shows the pitch and the active ledger mode", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByRole("heading", { name: "No receipt, no advance" })).toBeVisible();
  await expect(page.getByTestId("ledger-mode")).toContainText("mock · simulated ledger");
});

test("home page leads to the guided demo and to the receipt verification", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByRole("link", { name: "Verify a receipt" })).toHaveAttribute(
    "href",
    "/verify",
  );
  await page.getByRole("link", { name: "Run the guided demo" }).click();
  await expect(page).toHaveURL(/\/demo$/);
  await expect(page.getByRole("heading", { name: "Guided demo" })).toBeVisible();
});
