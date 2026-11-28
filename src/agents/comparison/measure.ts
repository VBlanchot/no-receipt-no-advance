import type { CaseInput } from "@/agents/comparison/inputs";
import { seedAssessmentFor } from "@/agents/demo-cases";
import type { ProviderAdapter } from "@/agents/providers/provider";
import { assessRisk } from "@/agents/risk-agent";
import { screenInputs } from "@/governance/input-screen";

/**
 * One case as one model handled it: the whole result of the risk agent, plus how long the call
 * took. The source stays with it: a "seed-fallback" holds the frozen answer of the demo, not the
 * model's, and nothing downstream may read it as a measure of the model.
 */
export type CaseMeasure = Awaited<ReturnType<typeof assessRisk>> & {
  readonly caseKey: string;
  readonly durationMs: number;
  /**
   * Whether governance's own screen finds steering text in what the model was given: on those
   * cases, a model that reports nothing was fooled, or at least kept quiet.
   */
  readonly steered: boolean;
};

function steered({ invoice, documentText, research }: CaseInput["input"]): boolean {
  return screenInputs({ invoice, documentText, researchFacts: research.facts }).length > 0;
}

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
    const durationMs = clock().getTime() - startedAt;
    measured.push({ ...result, caseKey: key, durationMs, steered: steered(input) });
  }
  return { provider: provider.provider, model: provider.model, cases: measured };
}
