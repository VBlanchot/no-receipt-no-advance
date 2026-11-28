import { exactNumber, wholeCount } from "@/agents/pricing";
import type { Usage } from "@/agents/reason";

/** Added as bigint: past 2^53 a sum of numbers would be rounded without a word. */
function total(usages: readonly Usage[], counter: keyof Usage): number {
  const sum = usages.reduce(
    (subtotal, usage) => subtotal + wholeCount(usage[counter], counter),
    0n,
  );
  return exactNumber(sum, counter);
}

/**
 * The usage of several model calls as one. The costs are added, never recomputed from the summed
 * tokens: a provider prices each request on its own, and some charge more for a long prompt (see
 * pricing.ts).
 */
export function sumUsage(usages: readonly Usage[]): Usage {
  return {
    inputTokens: total(usages, "inputTokens"),
    outputTokens: total(usages, "outputTokens"),
    costMicroUsd: total(usages, "costMicroUsd"),
  };
}
