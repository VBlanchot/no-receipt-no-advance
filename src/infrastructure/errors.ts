/**
 * The registry: every error code the API may show, and its HTTP status. A code is part of the
 * API contract, so it is added here on purpose and never renamed.
 */
const HTTP_STATUS = {
  VALIDATION: 400,
  UNAUTHENTICATED: 401,
  CASE_NOT_FOUND: 404,
  INVALID_TRANSITION: 409,
  DOUBLE_FINANCING: 409,
  GOVERNANCE_REFUSED: 422,
  INTERNAL: 500,
  // The codes of the Kaspa ledger (kaspa/kaspa-ledger.ts) and of its client (kaspa/client.ts).
  // Their messages name public things only: addresses, transaction ids, amounts, a node's words.
  /** Funds were asked on a receipt that records a refusal, or that is not the escrow's. */
  RECEIPT_NOT_GRANTED: 422,
  RECEIPT_MISMATCH: 422,
  /** The node checked the transaction and refused it: for an escrow spend, the covenant spoke. */
  REJECTED: 422,
  /** The financier's wallet cannot pay that amount. */
  PAYMENT_NOT_BUILT: 422,
  /** The lock is not confirmed yet, or its coin is already spent: the state may still change. */
  ESCROW_UNFUNDED: 409,
  /** The active ledger does not do this operation at all, whatever the case. */
  UNSUPPORTED: 501,
  /** The indexer answered, with something that is not what was asked. */
  MALFORMED_RESPONSE: 502,
  /** No node or indexer could be reached, or the node cannot be written to yet. */
  UNAVAILABLE: 503,
  NODE_NOT_READY: 503,
} as const;

type ErrorCode = keyof typeof HTTP_STATUS;

/** What a caller is allowed to see of a failure. */
export interface HttpError {
  readonly status: number;
  readonly code: string;
  readonly message: string;
}

const INTERNAL_ERROR: HttpError = {
  status: HTTP_STATUS.INTERNAL,
  code: "INTERNAL",
  message: "Internal error.",
};

/**
 * An expected refusal. Its message is written for the caller: no personal data, no secret, no
 * internal detail, because it is sent back as it is.
 */
export class DomainError extends Error {
  override readonly name = "DomainError";

  constructor(
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
  }
}

/** Object.hasOwn, not `in`: "toString" and "constructor" are not error codes. */
function isRegistered(code: unknown): code is ErrorCode {
  return typeof code === "string" && Object.hasOwn(HTTP_STATUS, code);
}

/**
 * Lanes do not import each other: an error is recognised by a `code` of the registry, whatever
 * its class. Registering a code is the promise that its message is safe to show. Anything else
 * (unknown code, no code, a thrown string) may carry a path, a key or a name, so the caller gets
 * a generic 500 and the detail stays in the logs.
 */
export function toHttpError(error: unknown): HttpError {
  if (typeof error !== "object" || error === null) {
    return INTERNAL_ERROR;
  }
  const { code, message } = error as { code?: unknown; message?: unknown };
  if (!isRegistered(code) || typeof message !== "string") {
    return INTERNAL_ERROR;
  }
  return { status: HTTP_STATUS[code], code, message };
}
