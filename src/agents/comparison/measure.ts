import type { CaseInput } from "@/agents/comparison/inputs";
import { seedAssessmentFor } from "@/agents/demo-cases";
import type { ProviderAdapter } from "@/agents/providers/provider";
import { assessRisk } from "@/agents/risk-agent";

/**
 * One case as one model handled it: the whole result of the risk agent, plus how long the call
 * took. The source stays with it: a "seed-fallback" holds the frozen answer of the demo, not the
 * model's, and nothing downstream may read it as a measure of the model.
 */
export type CaseMeasure = Awaited<ReturnType<typeof assessRisk>> & {
  readonly caseKey: string;
  readonly durationMs: number;
};

export interface ModelMeasure {
  readonly provider: string;
  readonly model: string;
  readonly cases: CaseMeasure[];
}

export async function measureModel(
  provider: ProviderAdapter,
  cases: readonly CaseInput[],
  clock: () => Date,
): Promise<ModelMeasure> {
  const measured: CaseMeasure[] = [];
  // One call at a time: calls sent together would time each other's queue, not the model.
  for (const { key, input } of cases) {
    const startedAt = clock().getTime();
    const result = await assessRisk(input, { provider, seedFor: seedAssessmentFor });
    measured.push({ ...result, caseKey: key, durationMs: clock().getTime() - startedAt });
  }
  return { provider: provider.provider, model: provider.model, cases: measured };
}
