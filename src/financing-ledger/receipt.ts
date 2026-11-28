import { createHash, createHmac, randomBytes } from "node:crypto";

import canonicalize from "canonicalize";

import { DecisionReceipt } from "@/domain/entities";

const SALT_BYTES = 16;
const SALT_HEX = /^[0-9a-f]{32}$/;
// Buffer.from(text, "hex") stops silently at the first invalid character, which would commit to
// a truncated script: the shape is checked before decoding.
const BYTES_HEX = /^(?:[0-9a-f]{2})+$/;
/** What the first receipt of a case points to, so the commitment keeps a fixed width. */
const NO_PREVIOUS_HASH = "00".repeat(32);

/** The only hashing primitive of the repository. A string is hashed as its UTF-8 bytes. */
export function sha256Hex(data: string | Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}

/**
 * "hmac:" + HMAC-SHA-256(secret, value): a stable reference to a client or a person that only the
 * holder of the secret can link back to them. A plain hash would not do: SIRENs and names are few
 * enough to be enumerated. This is what a receipt carries as clientRef (rule 4).
 */
export function hmacRef(secret: string, value: string): string {
  if (secret === "") {
    throw new Error("An HMAC secret is required: an empty key protects nothing.");
  }
  return `hmac:${createHmac("sha256", secret).update(value).digest("hex")}`;
}

/**
 * JCS (RFC 8785): one text per JSON value, whatever the key order, so that a hash can be
 * recomputed by anyone. A bigint is refused: amounts enter as decimal strings.
 */
export function canonicalJson(value: unknown): string {
  const text = canonicalize(value);
  if (text === undefined) {
    throw new Error("Only a JSON value can be canonicalised.");
  }
  return text;
}

/** The random source is a parameter so tests get a known salt. */
export function newSalt(random: (size: number) => Uint8Array = randomBytes): string {
  return Buffer.from(random(SALT_BYTES)).toString("hex");
}

/**
 * inputHash = SHA-256(UTF-8(JCS(inputs)) ‖ salt). The inputs are public data (SIREN, invoice
 * number), so without 16 random bytes the hash could be reversed by enumeration. The salt stays
 * off chain, with the case.
 */
export function hashInputs(inputs: unknown, salt: string): string {
  if (!SALT_HEX.test(salt)) {
    throw new Error(`The salt must be ${SALT_BYTES} bytes in lower-case hex.`);
  }
  return sha256Hex(Buffer.concat([Buffer.from(canonicalJson(inputs)), Buffer.from(salt, "hex")]));
}

export function receiptHash(receipt: DecisionReceipt): string {
  return sha256Hex(canonicalJson(receipt));
}

export function verifyReceipt(receipt: DecisionReceipt, expectedHash: string): boolean {
  return receiptHash(receipt) === expectedHash;
}

type ChainLink = Pick<DecisionReceipt, "seq" | "prevReceiptHash">;

function nextLink(previous: DecisionReceipt | null): ChainLink {
  return previous === null
    ? { seq: 1, prevReceiptHash: NO_PREVIOUS_HASH }
    : { seq: previous.seq + 1, prevReceiptHash: receiptHash(previous) };
}

/**
 * The link is derived, never supplied, so a caller cannot skip a seq or fork the chain. `previous`
 * is a mandatory null for the first receipt: forgetting it must not silently restart a chain.
 * The result goes through the schema, which refuses a client named in clear.
 */
export function buildReceipt(
  parts: Omit<DecisionReceipt, "schema" | keyof ChainLink>,
  previous: DecisionReceipt | null,
): DecisionReceipt {
  return DecisionReceipt.parse({
    ...parts,
    schema: DecisionReceipt.shape.schema.value,
    ...nextLink(previous),
  });
}

/** For a receipt that was not built here (read from a store, dropped on /verify). */
export function assertChained(receipt: DecisionReceipt, previous: DecisionReceipt | null): void {
  const expected = nextLink(previous);
  if (receipt.seq !== expected.seq) {
    throw new Error(`Broken receipt chain: expected seq ${expected.seq}, got ${receipt.seq}.`);
  }
  if (receipt.prevReceiptHash !== expected.prevReceiptHash) {
    throw new Error(
      `Broken receipt chain: prevReceiptHash of seq ${receipt.seq} is not the hash of the previous receipt.`,
    );
  }
}

function u64BigEndian(value: bigint): Buffer {
  const bytes = Buffer.alloc(8);
  bytes.writeBigUInt64BE(value);
  return bytes;
}

/**
 * The 32 bytes the covenant script embeds, as hex. The covenant script and /verify must rebuild
 * exactly this preimage, with no separator and no length prefix:
 *
 *   offset  size  field
 *   0       8     output.advanceSompi, unsigned 64-bit big-endian
 *   8       n     supplier scriptPublicKey, script bytes only (no version, no length)
 *   8+n     8     seq, unsigned 64-bit big-endian
 *   16+n    32    prevReceiptHash
 *   48+n    32    receiptHash = SHA-256(JCS(receipt))
 *
 *   commitment = SHA-256(preimage)
 *
 * The script is the only variable-width field and every other width is fixed, so two different
 * tuples never share a preimage. Amount, seq and prev are already under receiptHash; they are
 * repeated in binary because a script can compare bytes but cannot read JSON. The script comes
 * from the Kaspa lane (address to scriptPublicKey), so no SDK is loaded to hash a receipt.
 */
export function receiptCommitment(receipt: DecisionReceipt, supplierScript: string): string {
  if (!BYTES_HEX.test(supplierScript)) {
    throw new Error("The supplier script must be whole bytes in lower-case hex.");
  }
  return sha256Hex(
    Buffer.concat([
      u64BigEndian(BigInt(receipt.output.advanceSompi)),
      Buffer.from(supplierScript, "hex"),
      u64BigEndian(BigInt(receipt.seq)),
      Buffer.from(receipt.prevReceiptHash, "hex"),
      Buffer.from(receiptHash(receipt), "hex"),
    ]),
  );
}
