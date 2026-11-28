import { exactNumber, wholeCount } from "@/agents/pricing";
import type { Usage } from "@/agents/reason";

/**
 * What the AI cost for one case. A case makes several model calls (reading the invoice, the
 * research on each company, the risk decision); the receipt holds one usage, their sum, and the
 * UI shows one row per call.
 */

/** One model call, as reason() and the agents report it, named by the step that made it. */
interface AiCall {
  readonly step: string;
  readonly model: { readonly provider: string; readonly name: string };
  readonly usage: Usage;
}

/** A row of the cost table of the UI. */
interface CallCost extends Usage {
  readonly step: string;
  readonly provider: string;
  readonly model: string;
}

interface CaseCost {
  /** The single usage recorded in the receipt. */
  readonly usage: Usage;
  readonly calls: readonly CallCost[];
}

/** Added as bigint: past 2^53 a sum of numbers would be rounded without a word. */
function total(calls: readonly AiCall[], counter: keyof Usage): number {
  const sum = calls.reduce(
    (subtotal, call) => subtotal + wholeCount(call.usage[counter], counter),
    0n,
  );
  return exactNumber(sum, counter);
}

function callCost({ step, model, usage }: AiCall): CallCost {
  const { inputTokens, outputTokens, costMicroUsd } = usage;
  return {
    step,
    provider: model.provider,
    model: model.name,
    inputTokens,
    outputTokens,
    costMicroUsd,
  };
}

/**
 * The costs are added, never recomputed from the summed tokens: a provider prices each request on
 * its own, and some charge more for a long prompt (see pricing.ts).
 */
export function caseCost(calls: readonly AiCall[]): CaseCost {
  return {
    usage: {
      inputTokens: total(calls, "inputTokens"),
      outputTokens: total(calls, "outputTokens"),
      costMicroUsd: total(calls, "costMicroUsd"),
    },
    calls: calls.map(callCost),
  };
}
