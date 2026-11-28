import { describe, expect, it } from "vitest";

import { KaspaClientError } from "@/financing-ledger/kaspa/client";
import { KaspaLedgerError } from "@/financing-ledger/kaspa/kaspa-ledger";
import { DomainError, toHttpError } from "@/infrastructure/errors";

const INTERNAL = { status: 500, code: "INTERNAL", message: "Internal error." };

/** What another lane throws: its own class, never imported here, recognised by its code alone. */
class WorkflowError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

describe("DomainError", () => {
  it("carries a stable code and a message that is safe to show", () => {
    const error = new DomainError("CASE_NOT_FOUND", "No financing case has this id.");

    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe("DomainError");
    expect(error.code).toBe("CASE_NOT_FOUND");
    expect(error.message).toBe("No financing case has this id.");
  });
});

describe("toHttpError", () => {
  it.each([
    ["VALIDATION", 400],
    ["UNAUTHENTICATED", 401],
    ["CASE_NOT_FOUND", 404],
    ["INVALID_TRANSITION", 409],
    ["DOUBLE_FINANCING", 409],
    ["GOVERNANCE_REFUSED", 422],
    ["INTERNAL", 500],
  ] as const)("maps the code %s to the status %i", (code, status) => {
    expect(toHttpError(new DomainError(code, "Shown to the caller."))).toEqual({
      status,
      code,
      message: "Shown to the caller.",
    });
  });

  it("maps an error of another lane by its code, without sharing a class", () => {
    const error = new WorkflowError("INVALID_TRANSITION", "A refused case cannot be advanced.");

    expect(toHttpError(error)).toEqual({
      status: 409,
      code: "INVALID_TRANSITION",
      message: "A refused case cannot be advanced.",
    });
  });

  it.each([
    ["RECEIPT_NOT_GRANTED", 422],
    ["RECEIPT_MISMATCH", 422],
    ["PAYMENT_NOT_BUILT", 422],
    ["ESCROW_UNFUNDED", 409],
    ["UNSUPPORTED", 501],
  ] as const)("answers the Kaspa ledger refusal %s with the status %i", (code, status) => {
    const refusal = new KaspaLedgerError(code, "The receipt records a refusal.");

    expect(toHttpError(refusal)).toEqual({
      status,
      code,
      message: "The receipt records a refusal.",
    });
  });

  it.each([
    ["REJECTED", 422],
    ["MALFORMED_RESPONSE", 502],
    ["UNAVAILABLE", 503],
    ["NODE_NOT_READY", 503],
  ] as const)("answers the Kaspa network failure %s with the status %i", (code, status) => {
    const failure = new KaspaClientError(code, "Refused to write: the node is still syncing.");

    expect(toHttpError(failure)).toEqual({
      status,
      code,
      message: "Refused to write: the node is still syncing.",
    });
  });

  it("maps a plain object that exposes a registered code", () => {
    expect(toHttpError({ code: "DOUBLE_FINANCING", message: "Already financed." })).toEqual({
      status: 409,
      code: "DOUBLE_FINANCING",
      message: "Already financed.",
    });
  });

  it("hides an unknown code and its message behind a generic 500", () => {
    const error = new WorkflowError("ENOENT", "open C:/keys/financier.key: no such file");

    expect(toHttpError(error)).toEqual(INTERNAL);
  });

  it("does not take a property inherited from Object for a registered code", () => {
    expect(toHttpError({ code: "toString", message: "leak" })).toEqual(INTERNAL);
    expect(toHttpError({ code: "constructor", message: "leak" })).toEqual(INTERNAL);
  });

  it.each([
    ["an error without a code", new Error("connect ECONNREFUSED 10.0.0.4:16210")],
    ["a code that is not a string", { code: 404, message: "leak" }],
    ["a registered code without a text message", { code: "CASE_NOT_FOUND", message: 42 }],
    ["a string", "CASE_NOT_FOUND"],
    ["null", null],
    ["undefined", undefined],
  ])("renders %s as a generic 500", (_case, thrown) => {
    expect(toHttpError(thrown)).toEqual(INTERNAL);
  });
});
