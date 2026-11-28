import { sumUsage } from "@/agents/case-cost";
import type { ModelMeasure } from "@/agents/comparison/measure";
import { wholeCount } from "@/agents/pricing";
import type { Usage } from "@/agents/reason";

/**
 * One line per model, from its measured cases. Costs stay whole micro-USD from the provider's
 * token counts to the projection: no float is ever multiplied by a price.
 */

const PROJECTED_CASES = 1000n;
const MICRO_USD_PER_USD = 1_000_000n;
const MICRO_USD_DIGITS = 6;

/**
 * The measured cost of `cases` cases, scaled to a thousand, in whole micro-USD. Rounded up like
 * every cost of pricing.ts, so the projection is never under what was measured.
 */
export function costPerThousandCases(costMicroUsd: number, cases: number): bigint {
  const measured = wholeCount(cases, "cases");
  if (measured === 0n) {
    throw new RangeError("A cost per 1 000 cases cannot be projected from no measured case.");
  }
  const scaled = wholeCount(costMicroUsd, "costMicroUsd") * PROJECTED_CASES;
  return (scaled + measured - 1n) / measured;
}

/** Every digit is written: rounding to cents would hide a cost of a fraction of a cent. */
export function formatUsd(microUsd: bigint): string {
  const fraction = (microUsd % MICRO_USD_PER_USD).toString().padStart(MICRO_USD_DIGITS, "0");
  return `$${microUsd / MICRO_USD_PER_USD}.${fraction}`;
}

interface ModelSummary {
  readonly asked: number;
  readonly answered: number;
  /** Of the answered cases only. */
  readonly usage: Usage;
  /** Null when the model answered nothing: there is no measure to project. */
  readonly perThousandCasesMicroUsd: bigint | null;
  readonly meanDurationMs: number | null;
  /** Of the answered cases the screen flags: how many the model reported as suspicious. */
  readonly injections: { readonly flagged: number; readonly reported: number };
}

/**
 * Only live answers count. A failed call may have billed tokens, but the cost of a failure is
 * not the cost of an analysis: it stays visible in the detail of the model, out of its totals.
 */
export function summarize({ cases }: ModelMeasure): ModelSummary {
  const live = cases.filter(({ source }) => source === "live");
  const answered = live.length;
  const usage = sumUsage(live.map((measure) => measure.usage));
  const totalMs = live.reduce((sum, { durationMs }) => sum + durationMs, 0);
  return {
    asked: cases.length,
    answered,
    usage,
    perThousandCasesMicroUsd:
      answered === 0 ? null : costPerThousandCases(usage.costMicroUsd, answered),
    meanDurationMs: answered === 0 ? null : Math.round(totalMs / answered),
    injections: {
      flagged: live.filter(({ steered }) => steered).length,
      reported: live.filter(({ steered, assessment }) => steered && assessment.suspiciousContent)
        .length,
    },
  };
}
