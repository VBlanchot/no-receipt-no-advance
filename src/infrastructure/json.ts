/**
 * JSON has no bigint: sompi leave as decimal strings, the spelling they have in a receipt, and the
 * one the domain schemas read back.
 */
export function toJson(payload: object): string {
  return JSON.stringify(payload, (_key, value: unknown) =>
    typeof value === "bigint" ? value.toString() : value,
  );
}
