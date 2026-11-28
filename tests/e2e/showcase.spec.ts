import { readFileSync } from "node:fs";

import { expect, test, type Locator, type Page } from "@playwright/test";

const DECK = "/showcase.html";
const TX_API = "https://api-tn10.kaspa.org/transactions/";
const TX_ID = /[0-9a-f]{64}/g;

// The pitch may only cite what the proof script recorded from the network.
const proofs = readFileSync(new URL("../../docs/proofs.md", import.meta.url), "utf8");

const LOCK = "52102d8886ef067bb122d31c811fc7a6d52ba889d4daafabd5f912d0b5e91736";
const WRONG_DESTINATION = "a49a96de4e5ba5b4c9fcaf17748ea653c154cbb6fb5b344fab6b10e3797504cc";
const WRONG_AMOUNT = "0d1c018f5cccfba3befb1c34b1df110ebd6f8f4b692cc1dfea70167640973b28";
const ADVANCE = "4fb726fb3780e878c713f49d455fa39e1b69e148e12adffe827380a6a81b32a0";

// Section 2 of the brief: the paragraph the team agreed to say as written.
const WHY_KASPA =
  "The money is locked in a layer-1 covenant whose script commits to the AI decision receipt: " +
  "the advance can only go to the supplier, only for the amount in the receipt, and every node " +
  "rejects anything else. Each invoice is its own UTXO, so cases are financed in parallel, and " +
  "the advance confirms in about one second. On Ethereum you would write a smart contract; on " +
  "Kaspa the rule lives in the coin itself, on a proof-of-work layer 1.";

// The 3-minute outline of the brief, then the two minutes of questions.
const OUTLINE = [
  { name: "Cover", time: "Before 0:00" },
  { name: "The problem", time: "0:00 → 0:30" },
  { name: "The product", time: "0:30 → 0:40" },
  { name: "Three actors and the covenant", time: "0:40 → 0:50" },
  { name: "Demo", time: "0:50 → 1:30" },
  { name: "Proven on testnet-10", time: "1:30 → 1:50" },
  { name: "The trapped invoice", time: "1:50 → 2:15" },
  { name: "Why Kaspa", time: "2:15 → 2:30" },
  { name: "AI cost", time: "2:30 → 2:40" },
  { name: "Limits we chose", time: "2:40 → 3:00" },
  { name: "Questions, part 1", time: "Q&A · 2 min" },
  { name: "Questions, part 2", time: "Q&A · 2 min" },
];

const QUESTIONS = [
  "What does the script check?",
  "What is enforced by the chain vs the app?",
  "What if the debtor never pays?",
  "What does the receipt prove?",
  "KAS volatility?",
  "How much does the AI cost?",
  "Can the web research be poisoned?",
  "Why not Ethereum?",
];

function slide(page: Page, name: string): Locator {
  return page.getByRole("region", { name, exact: true });
}

test("opens on the cover and moves with the keyboard, a click and the buttons", async ({
  page,
}) => {
  await page.goto(DECK);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("No receipt, no advance.");
  await expect(page.getByTestId("position")).toHaveText("01 / 12");

  await page.keyboard.press("ArrowRight");
  await expect(slide(page, "The problem")).toBeVisible();
  await expect(slide(page, "Cover")).toBeHidden();

  // A click on the right of the slide is the presenter's "next".
  await page.mouse.click(1000, 400);
  await expect(slide(page, "The product")).toBeVisible();

  await page.getByRole("button", { name: "Previous slide" }).click();
  await page.keyboard.press("ArrowLeft");
  await expect(slide(page, "Cover")).toBeVisible();

  await page.getByRole("button", { name: "Next slide" }).click();
  await expect(page.getByTestId("position")).toHaveText("02 / 12");
});

test("stops at both ends instead of wrapping around", async ({ page }) => {
  await page.goto(DECK);
  await page.keyboard.press("ArrowLeft");
  await expect(slide(page, "Cover")).toBeVisible();

  await page.keyboard.press("End");
  await page.keyboard.press("ArrowRight");
  await expect(slide(page, "Questions, part 2")).toBeVisible();
});

test("shows each slide of the outline with its time window", async ({ page }) => {
  await page.goto(DECK);
  for (const { name, time } of OUTLINE) {
    await expect(slide(page, name)).toBeVisible();
    await expect(slide(page, name).getByTestId("window")).toHaveText(time);
    await page.keyboard.press("ArrowRight");
  }
});

test("runs the pitch clock from the first timed slide and resets it", async ({ page }) => {
  await page.clock.install();
  await page.goto(DECK);
  await expect(page.getByTestId("clock")).toHaveText("0:00 / 3:00");

  await page.keyboard.press("ArrowRight");
  await page.clock.runFor(45_000);
  await expect(page.getByTestId("clock")).toHaveText("0:45 / 3:00");
  // 45 s in, the problem slide (0:00 → 0:30) is behind schedule.
  await expect(page.getByTestId("clock")).toHaveAttribute("data-late", "true");

  await page.keyboard.press("r");
  await expect(page.getByTestId("clock")).toHaveText("0:00 / 3:00");
  await expect(page.getByTestId("clock")).toHaveAttribute("data-late", "false");
});

test("cites only transactions recorded in docs/proofs.md", async ({ page }) => {
  await page.goto(DECK);
  const cited = new Set((await page.content()).match(TX_ID));

  expect([...cited].sort()).toEqual([LOCK, WRONG_DESTINATION, WRONG_AMOUNT, ADVANCE].sort());
  for (const id of cited) {
    expect(proofs).toContain(id);
  }
});

test("links the mined transactions to api-tn10 and quotes the node on the refused ones", async ({
  page,
}) => {
  await page.goto(`${DECK}#6`);
  const proof = slide(page, "Proven on testnet-10");
  await expect(proof).toBeVisible();

  // A refused spend was never mined: only the lock and the advance have a page to link to.
  const links = await proof
    .getByRole("link")
    .evaluateAll((anchors) => anchors.map((anchor) => anchor.getAttribute("href")));
  expect(links).toEqual([`${TX_API}${LOCK}`, `${TX_API}${ADVANCE}`]);

  for (const answer of [
    "failed to verify the signature script: script ran, but verification failed",
    "failed to verify the signature script: false stack entry at end of script execution",
  ]) {
    expect(proofs).toContain(answer);
    await expect(proof).toContainText(answer);
  }
  await expect(proof).toContainText("stand-in commitment");
});

test("gives the Why Kaspa paragraph of the brief word for word", async ({ page }) => {
  await page.goto(DECK);
  const text = await page.getByTestId("why-kaspa").textContent();

  expect(text?.replaceAll(/\s+/g, " ").trim()).toBe(WHY_KASPA);
});

test("presents the AI cost as an estimate from public prices", async ({ page }) => {
  await page.goto(`${DECK}#9`);
  const cost = slide(page, "AI cost");

  await expect(cost).toBeVisible();
  await expect(cost).toContainText("Estimate");
  await expect(cost).toContainText("not measured yet");
  await expect(cost).toContainText("93 000 input + 5 300 output tokens");
  await expect(cost).toContainText("$0.01195");
});

test("answers the probable jury questions on the backup slides", async ({ page }) => {
  await page.goto(`${DECK}#11`);
  const first = await slide(page, "Questions, part 1").getByRole("term").allTextContents();
  await page.keyboard.press("ArrowRight");
  const second = await slide(page, "Questions, part 2").getByRole("term").allTextContents();

  expect([...first, ...second].map((question) => question.trim())).toEqual(QUESTIONS);
});

test("loads nothing from another origin", async ({ page, baseURL }) => {
  const requested: string[] = [];
  page.on("request", (request) => requested.push(request.url()));
  await page.goto(DECK, { waitUntil: "networkidle" });

  expect(requested).toContain(`${baseURL}${DECK}`);
  expect(requested.filter((url) => !url.startsWith(`${baseURL}/`))).toEqual([]);
});
