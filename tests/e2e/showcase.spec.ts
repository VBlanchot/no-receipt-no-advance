import { readFileSync } from "node:fs";

import { expect, test, type Locator, type Page } from "@playwright/test";

const DECK = "/showcase.html";

// The pitch may only cite what the proof scripts recorded from the network.
const proofs = readFileSync(new URL("../../docs/proofs.md", import.meta.url), "utf8");

// The 3-minute pitch in order, then the two backups shown only if the live demo fails.
const SLIDES = [
  "Title",
  "Problem and market",
  "The advance rate",
  "What the AI costs",
  "How it works",
  "Classic factoring versus ProofPay",
  "Why Kaspa",
  "What comes next",
  "Backup: trapped invoice",
  "Backup: demo",
];

// The counter counts the pitch only; the two backups come after it.
const PITCH = 8;

function slide(page: Page, name: string): Locator {
  return page.getByRole("region", { name, exact: true });
}

test("opens on the title and moves with the keyboard, a click and the buttons", async ({
  page,
}) => {
  await page.goto(DECK);
  await expect(slide(page, "Title").getByRole("heading", { level: 1 })).toHaveText("ProofPay");
  await expect(page.getByTestId("position")).toHaveText(`1 / ${PITCH}`);

  await page.keyboard.press("ArrowRight");
  await expect(slide(page, "Problem and market")).toBeVisible();
  await expect(slide(page, "Title")).toBeHidden();

  // A click on the right of the slide is the presenter's "next".
  await page.mouse.click(1000, 400);
  await expect(slide(page, "The advance rate")).toBeVisible();

  await page.getByRole("button", { name: "Previous slide" }).click();
  await page.keyboard.press("ArrowLeft");
  await expect(slide(page, "Title")).toBeVisible();

  await page.getByRole("button", { name: "Next slide" }).click();
  await expect(page.getByTestId("position")).toHaveText(`2 / ${PITCH}`);
});

test("stops at both ends instead of wrapping around", async ({ page }) => {
  await page.goto(DECK);
  await page.keyboard.press("ArrowLeft");
  await expect(slide(page, "Title")).toBeVisible();

  await page.keyboard.press("End");
  await page.keyboard.press("ArrowRight");
  await expect(slide(page, "Backup: demo")).toBeVisible();
  await expect(page.getByTestId("position")).toHaveText("Backup 2");
});

test("shows every slide in the order of the pitch", async ({ page }) => {
  await page.goto(DECK);
  for (const name of SLIDES) {
    await expect(slide(page, name)).toBeVisible();
    await page.keyboard.press("ArrowRight");
  }
});

test("opens the slide named in the address", async ({ page }) => {
  await page.goto(`${DECK}#slide-7`);
  await expect(slide(page, "Why Kaspa")).toBeVisible();
});

test("shows the speaker notes of the current slide on demand", async ({ page }) => {
  await page.goto(DECK);
  await page.keyboard.press("ArrowRight");
  await expect(slide(page, "Speaker notes")).toBeHidden();

  await page.keyboard.press("n");
  await expect(slide(page, "Speaker notes")).toContainText("Late payment leaves French SMEs");
});

test("cites only transactions recorded in docs/proofs.md", async ({ page }) => {
  await page.goto(DECK);
  const cited = (await page.content()).match(/\b[0-9a-f]{8}(?=…)/g) ?? [];

  expect(cited.length).toBeGreaterThan(0);
  for (const prefix of cited) {
    expect(proofs).toMatch(new RegExp(`\\b${prefix}[0-9a-f]{56}\\b`));
  }
});

test("presents the AI cost as an assumption, not a measurement", async ({ page }) => {
  await page.goto(`${DECK}#slide-4`);
  const cost = slide(page, "What the AI costs");

  await expect(cost).toContainText("Assumed case");
  await expect(cost).toContainText("Not yet measured on a live case");
});

test("loads nothing from another origin", async ({ page, baseURL }) => {
  const requested: string[] = [];
  page.on("request", (request) => requested.push(request.url()));
  await page.goto(DECK, { waitUntil: "networkidle" });

  expect(requested).toContain(`${baseURL}${DECK}`);
  expect(requested.filter((url) => !url.startsWith(`${baseURL}/`))).toEqual([]);
});
