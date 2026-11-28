import { comparisonCandidates } from "@/agents/comparison/candidates";
import { comparisonInputs } from "@/agents/comparison/inputs";
import { measureModel, type ModelMeasure } from "@/agents/comparison/measure";
import { renderComparison } from "@/agents/comparison/report";
import { installedChatModels } from "@/agents/providers/ollama";

/**
 * The model comparison, end to end: find the models that can be asked, ask each one the five demo
 * cases, render what was measured. Everything that touches the outside (environment, network,
 * research, clock, console) is handed in, so the tests run it offline.
 */

interface CompareDeps {
  /** The raw environment: only the provider keys are read from it. */
  readonly source: Parameters<typeof comparisonCandidates>[0];
  readonly fetchFn: typeof fetch;
  readonly research: Parameters<typeof comparisonInputs>[0];
  readonly clock: () => Date;
  /** Progress, one line at a time: a run lasts minutes. */
  readonly say: (line: string) => void;
}

function answeredSomething({ cases }: ModelMeasure): boolean {
  return cases.some(({ source }) => source === "live");
}

/**
 * The report, or null when nothing was measured: no model could be asked, or none answered. The
 * caller then writes NOTHING. A comparison file exists only to hold measures; a table of
 * estimates, or of frozen seed answers, would read as one.
 */
export async function compareModels(deps: CompareDeps): Promise<string | null> {
  const { source, fetchFn, clock, say } = deps;
  const local = await installedChatModels(fetchFn);
  const { providers, skipped } = comparisonCandidates(source, fetchFn, local);
  if (providers.length === 0) {
    say("No model to compare: no provider API key is configured and Ollama has no chat model.");
    return null;
  }
  const { cases, companies } = await comparisonInputs(deps.research);
  const models: ModelMeasure[] = [];
  for (const provider of providers) {
    say(`Asking ${provider.provider}/${provider.model} about ${cases.length} cases.`);
    models.push(await measureModel(provider, cases, clock));
  }
  if (!models.some(answeredSomething)) {
    say("No model answered a single case: nothing was measured.");
    return null;
  }
  return renderComparison({ ranAt: clock().toISOString(), models, skipped, companies });
}
