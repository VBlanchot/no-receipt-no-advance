/**
 * How the demo writes amounts, rates and costs. Display only, and in integers from end to end:
 * a sompi amount is never turned into a JS number, which would lose sompi above 2^53 (rule 2).
 */

const SOMPI_DECIMALS = 8;
const BPS_DECIMALS = 2;
const MICRO_USD_DECIMALS = 6;
const BPS_PER_UNIT = 10_000n;

/** The locale is fixed: the server and the browser must write the same digits. */
function grouped(value: bigint): string {
  return value.toLocaleString("en-US");
}

/** An integer count of small units as a decimal number of the big one, trailing zeros dropped. */
function decimal(units: bigint, decimals: number): string {
  const scale = 10n ** BigInt(decimals);
  let fraction = (units % scale).toString().padStart(decimals, "0");
  while (fraction.endsWith("0")) {
    fraction = fraction.slice(0, -1);
  }
  const whole = grouped(units / scale);
  return fraction === "" ? whole : `${whole}.${fraction}`;
}

/** Sompi arrive as the decimal string the API writes. */
export function kas(amountSompi: string): string {
  return `${decimal(BigInt(amountSompi), SOMPI_DECIMALS)} KAS`;
}

export function sompi(amountSompi: string): string {
  return `${grouped(BigInt(amountSompi))} sompi`;
}

export function percent(bps: number): string {
  return `${decimal(BigInt(bps), BPS_DECIMALS)} %`;
}

/**
 * What share of an amount another one is, read from the two amounts and truncated to the basis
 * point. It describes what was decided; it decides nothing (the cap is governance's).
 */
export function shareOf(partSompi: string, wholeSompi: string): string {
  return percent(Number((BigInt(partSompi) * BPS_PER_UNIT) / BigInt(wholeSompi)));
}

/** A model call costs fractions of a cent: every decimal that counts is written. */
export function usd(costMicroUsd: number): string {
  return `$${decimal(BigInt(costMicroUsd), MICRO_USD_DECIMALS)}`;
}
