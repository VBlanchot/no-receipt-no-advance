import { describe, expect, it } from "vitest";

import { CHECK_TITLES, titleOf, verifyRequest } from "@/app/verify/verify-api";
import { checkReceipt } from "@/workflows/verification";

import { receiptJson } from "../../../fixtures/batipro";
import { CHECK_NAMES, world } from "../../../fixtures/verification";

const TXID = "cd".repeat(32);

describe("verifyRequest", () => {
  it("sends the receipt as the JSON value it was pasted as, and no transaction id", () => {
    const pasted = JSON.stringify(receiptJson, null, 2);

    expect(verifyRequest(pasted, "")).toEqual({
      path: "/api/verify",
      body: { receipt: receiptJson },
    });
  });

  it("adds the transaction id when one was typed, without the spaces around it", () => {
    expect(verifyRequest("{}", `  ${TXID}\n`)).toEqual({
      path: "/api/verify",
      body: { receipt: {}, txid: TXID },
    });
  });

  it("leaves a transaction id that is not one to the API, which refuses it with its reason", () => {
    expect(verifyRequest("{}", "not-a-txid")?.body).toEqual({ receipt: {}, txid: "not-a-txid" });
  });

  it.each([
    ["an empty field", ""],
    ["a receipt cut short", '{"schema":"nrna/1"'],
    ["plain text", "receipt-case-01.json"],
  ])("sends nothing for %s: it is not JSON", (_label, text) => {
    expect(verifyRequest(text, TXID)).toBeNull();
  });
});

describe("titleOf", () => {
  it("has a title in plain words for every check the API answers", async () => {
    const answered = (await checkReceipt((await world()).records, { receipt: null })).map(
      ({ name }) => name,
    );

    expect(answered).toEqual(CHECK_NAMES);
    expect(Object.keys(CHECK_TITLES)).toEqual(CHECK_NAMES);
  });

  it("names what each check is about", () => {
    expect(titleOf("receipt-hash")).toBe("Receipt hash recomputed");
    expect(titleOf("chain-link")).toContain("seq / prevReceiptHash");
    expect(titleOf("anchor")).toContain("AIA1");
  });

  it("shows a check it has no title for under its own name, never hides it", () => {
    expect(titleOf("a-later-check")).toBe("a-later-check");
  });
});
