/** The business codes of the API error registry, spelled the same: a new one is added there too. */
type RefusalCode =
  "CASE_NOT_FOUND" | "INVALID_TRANSITION" | "DOUBLE_FINANCING" | "GOVERNANCE_REFUSED";

/**
 * An expected "no", as opposed to a crash. The code is stable: the API layer maps it to an HTTP
 * status without importing this class. The message is shown to the caller as it is, so it never
 * carries personal data or a secret.
 */
export class Refusal extends Error {
  readonly code: RefusalCode;

  constructor(code: RefusalCode, message: string) {
    super(message);
    this.name = "Refusal";
    this.code = code;
  }
}
