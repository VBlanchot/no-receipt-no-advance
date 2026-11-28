const BPS_PER_UNIT = 10_000n;

/**
 * A share of an amount, in bigint from end to end (rule 2). The integer division drops the
 * fraction of a sompi, so a share never exceeds its rate. A fractional rate makes BigInt throw:
 * it is refused, not rounded.
 */
export function bpsOf(amountSompi: bigint, bps: number): bigint {
  return (amountSompi * BigInt(bps)) / BPS_PER_UNIT;
}
