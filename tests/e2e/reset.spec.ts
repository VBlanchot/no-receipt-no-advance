// Emptying the demo data from the page. It forgets every case of its server, so this file has a
// server of its own (playwright.config.ts).
import { expect, test } from "@playwright/test";

test("lets a visitor walk the same invoice again after a reset", async ({ page }) => {
  await page.goto("/demo");
  const invoice = page.getByRole("button", { name: /FA-2026-0042/ });
  const ask = page.getByRole("button", { name: "Ask the AI for a decision" });

  await invoice.click();
  await ask.click();
  await expect(page.getByTestId("headline-3")).toContainText("The rules grant");

  // A second submission of the same invoice is a double financing.
  await invoice.click();
  await ask.click();
  await expect(page.getByTestId("refusal")).toContainText("already registered");

  await page.getByTestId("reset-demo").click();
  await expect(page.getByTestId("step-1")).toContainText("Pick one of the demo invoices");

  await invoice.click();
  await ask.click();
  await expect(page.getByTestId("headline-3")).toContainText("The rules grant");
});
