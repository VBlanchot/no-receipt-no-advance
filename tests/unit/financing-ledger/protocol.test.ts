import { describe, expect, it } from "vitest";

import { DecisionReceipt } from "@/domain/entities";
import { decodeAnchorPayload, encodeAnchorPayload } from "@/financing-ledger/protocol";
import { receiptCommitment, receiptHash } from "@/financing-ledger/receipt";

import { receiptJson } from "../../fixtures/batipro";

/** "AIA1" in ASCII. */
const PREFIX = "41494131";
const HASH = "5a".repeat(32);
/** Every hex letter, so a change of case is visible. */
const LETTERS_HASH = "abcdef0123456789".repeat(4);
const PAYLOAD = PREFIX + HASH;

const receipt = DecisionReceipt.parse(receiptJson);

describe("encodeAnchorPayload", () => {
  it("is the magic and version AIA1 followed by the 32 bytes", () => {
    expect(encodeAnchorPayload(HASH)).toBe(`41494131${HASH}`);
    expect(Buffer.from(encodeAnchorPayload(HASH), "hex").subarray(0, 4).toString("ascii")).toBe(
      "AIA1",
    );
  });

  it("is 36 bytes in lower-case hex, ready for a Kaspa transaction payload", () => {
    expect(encodeAnchorPayload(LETTERS_HASH)).toMatch(/^[0-9a-f]{72}$/);
  });

  it.each([
    ["an empty hash", ""],
    ["31 bytes", "5a".repeat(31)],
    ["33 bytes", "5a".repeat(33)],
    ["half a byte too many", `${HASH}5`],
    ["a character that is not hex", `${"5a".repeat(31)}zz`],
    ["a hash in upper case", LETTERS_HASH.toUpperCase()],
    ["a hash with a 0x prefix", `0x${"5a".repeat(31)}`],
    ["a hash followed by a line break", `${HASH}\n`],
  ])("refuses %s", (_case, hash) => {
    expect(() => encodeAnchorPayload(hash)).toThrow(/32 bytes in lower-case hex/);
  });
});

describe("decodeAnchorPayload", () => {
  it.each([
    ["a receipt hash", receiptHash(receipt)],
    ["a receipt commitment", receiptCommitment(receipt, `20${"5a".repeat(32)}ac`)],
    ["32 zero bytes", "00".repeat(32)],
  ])("gives back %s that was encoded", (_case, hash) => {
    expect(decodeAnchorPayload(encodeAnchorPayload(hash))).toBe(hash);
  });

  it.each([
    ["an empty payload", ""],
    ["the prefix alone", PREFIX],
    ["another protocol", Buffer.from(`mc1{"t":"g","h":"${HASH}"}`).toString("hex")],
    ["another version of this protocol", `41494132${HASH}`],
    ["32 bytes with no prefix", HASH],
    ["a prefix that comes after other bytes", `00${PAYLOAD}`],
  ])("reads %s as foreign", (_case, payload) => {
    expect(decodeAnchorPayload(payload)).toBeNull();
  });

  it.each([
    ["a hash cut to 31 bytes", PAYLOAD.slice(0, -2)],
    ["a hash cut in the middle of a byte", PAYLOAD.slice(0, -1)],
    ["a hash cut to one byte", `${PREFIX}5a`],
  ])("reads %s as truncated", (_case, payload) => {
    expect(decodeAnchorPayload(payload)).toBeNull();
  });

  it.each([
    ["one byte after the hash", `${PAYLOAD}00`],
    ["half a byte after the hash", `${PAYLOAD}0`],
    ["a second payload after the first", PAYLOAD + PAYLOAD],
    ["a megabyte after the hash", PAYLOAD + "00".repeat(1_000_000)],
  ])("reads %s as over-long", (_case, payload) => {
    expect(decodeAnchorPayload(payload)).toBeNull();
  });

  it.each([
    ["a letter that is not hex in the hash", `${PAYLOAD.slice(0, -2)}zz`],
    ["a space inside the hash", `${PREFIX}${"5a".repeat(31)} 5`],
    ["a line break after the hash", `${PAYLOAD}\n`],
    ["a 0x prefix", `0x${PAYLOAD}`],
    ["the prefix as text", `AIA1${HASH}`],
    ["text that is not hex at all", "not a payload"],
  ])("reads %s as not hex", (_case, payload) => {
    expect(decodeAnchorPayload(payload)).toBeNull();
  });

  it("reads the same bytes whatever the case of the hex, and answers in lower case", () => {
    const payload = encodeAnchorPayload(LETTERS_HASH);
    const mixedCase = PREFIX + LETTERS_HASH.slice(0, 32).toUpperCase() + LETTERS_HASH.slice(32);

    expect(decodeAnchorPayload(payload.toUpperCase())).toBe(LETTERS_HASH);
    expect(decodeAnchorPayload(mixedCase)).toBe(LETTERS_HASH);
  });
});
