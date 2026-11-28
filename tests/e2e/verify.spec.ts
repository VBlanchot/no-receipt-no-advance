// /verify as a visitor uses it, in a real browser, on the offline mock ledger. Each demo invoice
// can be financed once per server and the other spec files finance all five, so this one submits
// the nominal invoice to another debtor: a different invoice for the registry, the same supplier
// and number for the frozen answer of the AI.
import { type APIRequestContext, expect, type Page, test } from "@playwright/test";

import { E2E_API_TOKEN } from "./api-token";

const authorization = `Bearer ${E2E_API_TOKEN}`;
/** Nine digits that fail the checksum of a SIREN: no legal entity holds this one. */
const E2E_DEBTOR = "999999999";
const ALL_CHECKS = [
  "receipt-schema",
  "receipt-hash",
  "chain-link",
  "anchor",
  "anchor-date",
  "escrow-address",
  "escrow-funded",
  "advance-paid",
];

interface PaidCase {
  readonly receipts: { readonly hash: string; readonly receipt: { readonly caseId: string } }[];
  readonly txids: { readonly advance: string };
  readonly escrow: { readonly address: string };
}

/** The nominal flow through the API: decision, receipt, funds locked, advance paid. */
async function paidCase(request: APIRequestContext): Promise<PaidCase> {
  const post = async (path: string, data: object) => {
    const answer = await request.post(path, { data, headers: { authorization } });
    expect(answer.status(), `${path}: ${await answer.text()}`).toBe(200);
    return answer.json();
  };
  const catalogue = await (
    await request.get("/api/demo-cases", { headers: { authorization } })
  ).json();
  const nominal = catalogue.cases.find(({ key }: { key: string }) => key === "nominal");
  const decided = await post("/api/cases", {
    invoice: { ...nominal.invoice, debtorSiren: E2E_DEBTOR },
    documentText: nominal.documentText,
  });
  return post(`/api/cases/${decided.id}/advance`, {});
}

/** The receipt as /demo hands it over: the downloaded file, byte for byte. */
function fileOf({ receipt }: PaidCase["receipts"][number]) {
  return {
    name: `receipt-${receipt.caseId}-seq1.json`,
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(receipt, null, 2)),
  };
}

const check = (page: Page, name: string) => page.getByTestId(`check-${name}`);

let paid: PaidCase;

test.beforeAll(async ({ request }) => {
  paid = await paidCase(request);
});

test("says what a receipt proves and which ledger answers before any check", async ({ page }) => {
  await page.goto("/verify");

  await expect(page.getByRole("heading", { name: "Verify a receipt" })).toBeVisible();
  await expect(page.getByTestId("ledger-mode")).toContainText("mock · simulated ledger");
  await expect(page.getByTestId("ledger-source")).toContainText("no chain is read");
  await expect(page.getByTestId("proves")).toContainText("Which decision was made");
  await expect(page.getByTestId("does-not-prove")).toContainText("That the decision was right.");
  await expect(page.getByTestId("does-not-prove")).toContainText("That the inputs were true");
  await expect(page.getByTestId("verdict")).toHaveCount(0);
});

test("keeps every check on the receipt file of a paid case", async ({ page }) => {
  const [issued] = paid.receipts;
  if (issued === undefined) {
    throw new Error("The paid case holds no receipt.");
  }
  await page.goto("/verify");

  await page.getByTestId("receipt-file").setInputFiles(fileOf(issued));
  await expect(page.getByTestId("receipt-input")).toHaveValue(/"schema": "nrna\/1"/);
  await page.getByRole("button", { name: "Verify the receipt" }).click();

  await expect(page.getByTestId("verdict")).toContainText("Every check holds (8 of 8)");
  for (const name of ALL_CHECKS) {
    await expect(check(page, name)).toContainText("✅");
  }
  await expect(page.getByText("❌")).toHaveCount(0);

  // What was found is written next to each check, starting with the hash anyone can recompute.
  await expect(check(page, "receipt-hash")).toContainText(`Recomputed ${issued.hash}`);
  await expect(check(page, "chain-link")).toContainText("seq 1");
  await expect(check(page, "anchor")).toContainText(paid.txids.advance);
  await expect(check(page, "anchor")).toContainText("AIA1");
  await expect(check(page, "escrow-address")).toContainText(paid.escrow.address);
  await expect(check(page, "advance-paid")).toContainText("paid 900000000 sompi");

  // The ledger that answered is named for what it is (rule 7).
  await expect(page.getByTestId("ledger-mode")).toContainText("mock · simulated ledger");
  await expect(page.getByTestId("escrow-mode")).toContainText("payload");
  await expect(page.getByTestId("ledger-source")).toContainText("no chain is read");
});

test("breaks the hash and the address checks when one character of the receipt changes", async ({
  page,
}) => {
  const [issued] = paid.receipts;
  const text = JSON.stringify(issued?.receipt, null, 2);
  await page.goto("/verify");

  // One character: the score 82 becomes 83.
  expect(text).toContain('"score": 82');
  await page.getByTestId("receipt-input").fill(text.replace('"score": 82', '"score": 83'));
  await page.getByTestId("txid-input").fill(paid.txids.advance);
  await page.getByRole("button", { name: "Verify the receipt" }).click();

  await expect(page.getByTestId("verdict")).toContainText("this receipt is not verified");
  await expect(check(page, "receipt-schema")).toContainText("✅");
  await expect(check(page, "receipt-hash")).toContainText("❌");
  await expect(check(page, "receipt-hash")).toContainText("it is not the hash of receipt 1");
  await expect(check(page, "anchor")).toContainText("❌");
  await expect(check(page, "escrow-address")).toContainText("❌");
  await expect(check(page, "escrow-funded")).toContainText("❌");

  // A verdict never stays next to a receipt that was edited since.
  await page.getByTestId("receipt-input").fill(text);
  await expect(page.getByTestId("verdict")).toHaveCount(0);
  await page.getByRole("button", { name: "Verify the receipt" }).click();
  await expect(page.getByTestId("verdict")).toContainText("Every check holds");
});

test("sends nothing that is not JSON, and shows why the API refuses a transaction id", async ({
  page,
}) => {
  const [issued] = paid.receipts;
  await page.goto("/verify");

  await page.getByTestId("receipt-input").fill("receipt-case-01.json");
  await page.getByRole("button", { name: "Verify the receipt" }).click();
  await expect(page.getByTestId("verify-refusal")).toContainText("This is not JSON");

  await page.getByTestId("receipt-input").fill(JSON.stringify(issued?.receipt));
  await page.getByTestId("txid-input").fill("not-a-transaction-id");
  await page.getByRole("button", { name: "Verify the receipt" }).click();
  await expect(page.getByTestId("verify-refusal")).toContainText("Refused by the API");
  await expect(page.getByTestId("verdict")).toHaveCount(0);
});
