import { describe, expect, it } from "vitest";

import { CurrentReceipt, DecisionReceipt } from "@/domain/entities";
import {
  assertChained,
  buildReceipt,
  canonicalJson,
  hashInputs,
  hmacRef,
  newSalt,
  receiptCommitment,
  receiptHash,
  sha256Hex,
  verifyReceipt,
} from "@/financing-ledger/receipt";

import { invoiceJson, receiptJson, receiptV1Json, researchJson } from "../../fixtures/batipro";

const ZERO_HASH = "00".repeat(32);
const OTHER_HASH = "11".repeat(32);
const SALT = "000102030405060708090a0b0c0d0e0f";
/** A Schnorr pay-to-pubkey script: push 32 bytes, the key, OP_CHECKSIG. */
const SUPPLIER_SCRIPT = `20${"5a".repeat(32)}ac`;
const ABOVE_2_POW_53 = "9007199254740993";

const genesis = CurrentReceipt.parse(receiptJson);
const { schema: _schema, seq: _seq, prevReceiptHash: _prev, ...parts } = genesis;

const withOutput = (patch: Partial<CurrentReceipt["output"]>): CurrentReceipt => ({
  ...genesis,
  output: { ...genesis.output, ...patch },
});

describe("sha256Hex", () => {
  it("matches the FIPS 180-4 test vectors", () => {
    expect(sha256Hex("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
    expect(sha256Hex("")).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  });

  it("hashes a string as its UTF-8 bytes", () => {
    expect(sha256Hex(new TextEncoder().encode("reçu"))).toBe(sha256Hex("reçu"));
  });
});

describe("hmacRef", () => {
  const SECRET = "a-test-secret-never-used-anywhere-else";

  it("is HMAC-SHA-256 behind the hmac: prefix, as in test case 2 of RFC 4231", () => {
    expect(hmacRef("Jefe", "what do ya want for nothing?")).toBe(
      "hmac:5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843",
    );
  });

  it("has the only shape a receipt accepts as clientRef", () => {
    const clientRef = hmacRef(SECRET, "745420653");

    expect(CurrentReceipt.shape.clientRef.safeParse(clientRef).success).toBe(true);
  });

  it("names the same value the same way, and another value another way", () => {
    expect(hmacRef(SECRET, "745420653")).toBe(hmacRef(SECRET, "745420653"));
    expect(hmacRef(SECRET, "552037806")).not.toBe(hmacRef(SECRET, "745420653"));
  });

  it("cannot be recomputed by someone who enumerates SIRENs without the secret", () => {
    const reference = hmacRef(SECRET, "745420653");

    expect(reference).not.toBe(hmacRef("another-secret", "745420653"));
    expect(reference).not.toBe(`hmac:${sha256Hex("745420653")}`);
  });

  it("refuses an empty secret", () => {
    expect(() => hmacRef("", "745420653")).toThrow(/secret/);
  });
});

describe("canonicalJson", () => {
  it("sorts keys, drops whitespace and prints numbers the RFC 8785 way", () => {
    const value = { b: [true, null, 4.5], a: "é", "10": 1e21, nested: { z: 0.002, y: "" } };

    expect(canonicalJson(value)).toBe(
      '{"10":1e+21,"a":"é","b":[true,null,4.5],"nested":{"y":"","z":0.002}}',
    );
  });

  it("orders keys by UTF-16 code unit, as in the RFC 8785 sorting example", () => {
    const value = {
      "€": "Euro Sign",
      "\r": "Carriage Return",
      דּ: "Hebrew Letter Dalet With Dagesh",
      "1": "One",
      "😀": "Emoji: Grinning Face",
      "\u0080": "Control",
      ö: "Latin Small Letter O With Diaeresis",
    };

    const sorted = ["\r", "1", "\u0080", "ö", "€", "😀", "דּ"] as const;
    const members = sorted.map((key) => `${JSON.stringify(key)}:${JSON.stringify(value[key])}`);

    expect(canonicalJson(value)).toBe(`{${members.join(",")}}`);
  });

  it("gives the same text whatever the key order", () => {
    expect(canonicalJson({ amount: "1", number: "FA-1" })).toBe(
      canonicalJson({ number: "FA-1", amount: "1" }),
    );
  });

  it("keeps a decimal string above 2^53 digit for digit", () => {
    expect(canonicalJson({ advanceSompi: ABOVE_2_POW_53 })).toBe(
      `{"advanceSompi":"${ABOVE_2_POW_53}"}`,
    );
  });

  it("refuses a bigint: amounts enter as decimal strings", () => {
    expect(() => canonicalJson({ amount: 900_000_000_000n })).toThrow(TypeError);
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY])("refuses the number %s", (value) => {
    expect(() => canonicalJson({ value })).toThrow(/not allowed/);
  });

  it("refuses a value that is not JSON", () => {
    expect(() => canonicalJson(undefined)).toThrow(/JSON/);
  });
});

describe("newSalt", () => {
  it("draws 16 bytes from the given random source", () => {
    const sizes: number[] = [];
    const source = (size: number) => {
      sizes.push(size);
      return Uint8Array.from({ length: size }, (_, index) => index);
    };

    expect(newSalt(source)).toBe(SALT);
    expect(sizes).toEqual([16]);
  });

  it("draws a fresh 16-byte salt from the system by default", () => {
    const first = newSalt();

    expect(first).toMatch(/^[0-9a-f]{32}$/);
    expect(newSalt()).not.toBe(first);
  });
});

describe("hashInputs", () => {
  const inputs = { invoice: invoiceJson, research: researchJson };

  it("is SHA-256 over the canonical JSON followed by the 16 salt bytes", () => {
    const bytes = Buffer.concat([Buffer.from('{"number":"FA-1"}'), Buffer.from(SALT, "hex")]);

    expect(hashInputs({ number: "FA-1" }, SALT)).toBe(sha256Hex(bytes));
  });

  it("is stable whatever the key order", () => {
    const reordered = { research: researchJson, invoice: invoiceJson };

    expect(hashInputs(reordered, SALT)).toBe(hashInputs(inputs, SALT));
  });

  it("changes with the salt, so public data cannot be guessed from the hash", () => {
    expect(hashInputs(inputs, "ff".repeat(16))).not.toBe(hashInputs(inputs, SALT));
  });

  it("changes when an input changes", () => {
    const altered = { ...inputs, invoice: { ...invoiceJson, amount: "1000000000001" } };

    expect(hashInputs(altered, SALT)).not.toBe(hashInputs(inputs, SALT));
  });

  it.each([
    ["shorter than 16 bytes", "00".repeat(15)],
    ["longer than 16 bytes", "00".repeat(17)],
    ["not hex", "zz".repeat(16)],
    ["empty", ""],
  ])("refuses a salt that is %s", (_label, salt) => {
    expect(() => hashInputs(inputs, salt)).toThrow(/salt/i);
  });
});

describe("receiptHash", () => {
  // Pinned on purpose: a receipt anchored on chain must hash to the same value forever.
  it("gives the BatiPro receipt its pinned hash", () => {
    expect(receiptHash(genesis)).toBe(
      "1acb89f889c246e2435d0f8839382207db54bdf37f505297629c0a9e812432e5",
    );
  });

  it("still gives the nrna/1 BatiPro receipt the hash it was anchored under", () => {
    expect(receiptHash(DecisionReceipt.parse(receiptV1Json))).toBe(
      "4c657c362f7c7179b9c66dc2860e987e5116b917368c5b6d883b8cb06d26dd49",
    );
  });

  it("is stable whatever the key order", () => {
    const { output, model, ...rest } = genesis;
    const { decision, ...restOfOutput } = output;
    const reordered: CurrentReceipt = {
      output: { ...restOfOutput, decision },
      ...rest,
      model,
    };

    expect(Object.keys(reordered)).not.toEqual(Object.keys(genesis));
    expect(receiptHash(reordered)).toBe(receiptHash(genesis));
  });

  it("tells apart two advances that collide as JavaScript numbers", () => {
    const below = withOutput({ advanceSompi: "9007199254740992" });
    const above = withOutput({ advanceSompi: ABOVE_2_POW_53 });

    expect(Number(below.output.advanceSompi)).toBe(Number(above.output.advanceSompi));
    expect(receiptHash(above)).not.toBe(receiptHash(below));
  });
});

describe("verifyReceipt", () => {
  const expected = receiptHash(genesis);

  it("accepts the receipt that was hashed", () => {
    expect(verifyReceipt(genesis, expected)).toBe(true);
  });

  it.each([
    ["one digit of the advance", withOutput({ advanceSompi: "900000000001" })],
    [
      "one letter of a reason",
      withOutput({ modelReasons: ["Debtor has no insolvency proceedings on recorD."] }),
    ],
    ["the score", withOutput({ score: 83 })],
    ["the source", { ...genesis, source: "seed" as const }],
    ["an extra field", { ...genesis, note: "approved by phone" }],
  ])("detects a receipt modified by %s", (_label, tampered) => {
    expect(verifyReceipt(tampered, expected)).toBe(false);
  });
});

describe("buildReceipt", () => {
  it("starts a chain at seq 1, pointing to 32 zero bytes", () => {
    const first = buildReceipt(parts, null);

    expect(first).toEqual(genesis);
    expect(first.seq).toBe(1);
    expect(first.prevReceiptHash).toBe(ZERO_HASH);
    expect(first.schema).toBe("nrna/2");
  });

  it("links the next receipt to the hash of the previous one", () => {
    const second = buildReceipt({ ...parts, source: "seed" }, genesis);

    expect(second.seq).toBe(2);
    expect(second.prevReceiptHash).toBe(receiptHash(genesis));
    expect(second.source).toBe("seed");
  });

  it("refuses parts that name the client in clear", () => {
    expect(() => buildReceipt({ ...parts, clientRef: "BatiPro SAS" }, null)).toThrow(/HMAC/);
  });
});

describe("assertChained", () => {
  const second = buildReceipt(parts, genesis);
  const third = buildReceipt(parts, second);

  it("accepts a genesis receipt and each receipt built on the previous one", () => {
    expect(() => assertChained(genesis, null)).not.toThrow();
    expect(() => assertChained(second, genesis)).not.toThrow();
    expect(() => assertChained(third, second)).not.toThrow();
  });

  it("refuses a skipped seq", () => {
    expect(() => assertChained(third, genesis)).toThrow("expected seq 2, got 3");
  });

  it("refuses a replayed seq", () => {
    expect(() => assertChained(genesis, genesis)).toThrow("expected seq 2, got 1");
  });

  it("refuses a receipt that points to another previous receipt", () => {
    const fork = { ...second, prevReceiptHash: receiptHash(second) };

    expect(() => assertChained(fork, genesis)).toThrow(/prevReceiptHash/);
  });

  it("refuses a first receipt that is not at seq 1", () => {
    expect(() => assertChained({ ...genesis, seq: 0 }, null)).toThrow("expected seq 1, got 0");
  });

  it("refuses a first receipt that claims a previous one", () => {
    expect(() => assertChained({ ...genesis, prevReceiptHash: OTHER_HASH }, null)).toThrow(
      /prevReceiptHash/,
    );
  });
});

describe("receiptCommitment", () => {
  const commitment = receiptCommitment(genesis, SUPPLIER_SCRIPT);

  it("is 32 bytes", () => {
    expect(commitment).toMatch(/^[0-9a-f]{64}$/);
  });

  it("hashes amount, supplier script, seq, previous hash and receipt hash in that order", () => {
    const layout = [
      "000000d18c2e2800",
      SUPPLIER_SCRIPT,
      "0000000000000001",
      ZERO_HASH,
      receiptHash(genesis),
    ];

    expect(commitment).toBe(sha256Hex(Buffer.from(layout.join(""), "hex")));
  });

  it("encodes an amount above 2^53 without losing a sompi", () => {
    const receipt = withOutput({ advanceSompi: ABOVE_2_POW_53 });
    const layout = [
      "0020000000000001",
      SUPPLIER_SCRIPT,
      "0000000000000001",
      ZERO_HASH,
      receiptHash(receipt),
    ];

    expect(receiptCommitment(receipt, SUPPLIER_SCRIPT)).toBe(
      sha256Hex(Buffer.from(layout.join(""), "hex")),
    );
  });

  it.each([
    ["the amount", withOutput({ advanceSompi: "900000000001" })],
    ["the seq", { ...genesis, seq: 2 }],
    ["the previous receipt hash", { ...genesis, prevReceiptHash: OTHER_HASH }],
    ["the receipt", withOutput({ modelReasons: ["Another reason."] })],
  ])("changes with %s", (_label, receipt) => {
    expect(receiptCommitment(receipt, SUPPLIER_SCRIPT)).not.toBe(commitment);
  });

  it("changes with the supplier script", () => {
    const otherSupplier = `20${"5b".repeat(32)}ac`;

    expect(receiptCommitment(genesis, otherSupplier)).not.toBe(commitment);
  });

  it.each([
    ["empty", ""],
    ["half a byte", "20a"],
    ["not hex", "kaspatest:qpbatipro"],
    ["upper-case hex", "20AC"],
  ])("refuses a supplier script that is %s", (_label, script) => {
    expect(() => receiptCommitment(genesis, script)).toThrow(/script/i);
  });

  it("refuses an amount that does not fit in 8 bytes", () => {
    const receipt = withOutput({ advanceSompi: "18446744073709551616" });

    expect(() => receiptCommitment(receipt, SUPPLIER_SCRIPT)).toThrow(RangeError);
  });
});
