import { Hash32 } from "@/domain/entities";

/**
 * "AIA1" in ASCII: three bytes of magic so an indexer finds our transactions among all the others,
 * one of version so a later format can never be read as this one.
 */
const ANCHOR_PREFIX = "41494131";

/**
 * The payload of the transaction that anchors a decision: the prefix, then the 32 bytes (a receipt
 * hash or a receipt commitment), 36 bytes in all, as the hex a Kaspa transaction carries. A hash
 * that is not in the repository's one spelling (lower-case hex) is a caller's bug, so it is
 * refused, not repaired.
 */
export function encodeAnchorPayload(hash: string): string {
  return ANCHOR_PREFIX + Hash32.parse(hash);
}

/**
 * Null for anything that is not exactly one anchor: the chain is full of other people's payloads,
 * so a foreign or damaged one is an ordinary answer, never an error. The case is folded because
 * the payload comes from a node or an explorer and hex case is not part of the bytes; the hash
 * returned is lower-case, so it compares with `===` to one computed here.
 */
export function decodeAnchorPayload(payload: string): string | null {
  const hex = payload.toLowerCase();
  if (!hex.startsWith(ANCHOR_PREFIX)) {
    return null;
  }
  const hash = Hash32.safeParse(hex.slice(ANCHOR_PREFIX.length));
  return hash.success ? hash.data : null;
}
