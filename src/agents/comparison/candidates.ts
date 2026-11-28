import { PRICE_TABLE } from "@/agents/pricing";
import { providerFromEnv } from "@/agents/providers/from-env";
import type { ProviderAdapter } from "@/agents/providers/provider";
import type { SourceResult } from "@/agents/research/fetch-json";
import { loadEnv } from "@/infrastructure/config/env";

/**
 * Which models a comparison run can really ask. A hosted model needs the key of its provider and
 * a price, so the candidates are the rows of the price table; a local model needs to be installed.
 * Whatever is left out is named with its reason, so a missing line of the report is never a guess.
 */

export interface SkippedModel {
  readonly name: string;
  readonly reason: string;
}

interface Candidates {
  readonly providers: ProviderAdapter[];
  readonly skipped: SkippedModel[];
}

/** The raw environment, as `process.env` gives it. */
type EnvSource = Readonly<Record<string, string | undefined>>;

const LOCAL_PROVIDER = "ollama";

function localModels(local: SourceResult<string[]>): string[] {
  return local.ok ? local.value : [];
}

function localSkip(local: SourceResult<string[]>): SkippedModel[] {
  if (!local.ok) {
    const reason = `the local Ollama did not answer (${local.failure.reason})`;
    return [{ name: LOCAL_PROVIDER, reason }];
  }
  return local.value.length === 0
    ? [{ name: LOCAL_PROVIDER, reason: "no chat model is installed in the local Ollama" }]
    : [];
}

/**
 * Each model goes through the registry the app itself uses (providerFromEnv), as if the
 * environment had chosen it: AI_PROVIDER and AI_MODEL are overridden, the keys are read as they
 * are. So a model is compared exactly as the app would call it, and a provider without its key
 * gives no adapter, here as there.
 */
export function comparisonCandidates(
  source: EnvSource,
  fetchFn: typeof fetch,
  local: SourceResult<string[]>,
): Candidates {
  const models = [
    ...PRICE_TABLE.map(({ provider, model }) => ({ provider, model })),
    ...localModels(local).map((model) => ({ provider: LOCAL_PROVIDER, model })),
  ];
  const providers: ProviderAdapter[] = [];
  const skipped: SkippedModel[] = [];
  for (const { provider, model } of models) {
    const env = loadEnv({ ...source, AI_PROVIDER: provider, AI_MODEL: model });
    const adapter = providerFromEnv(env, fetchFn);
    if (adapter === null) {
      const reason = `no API key for ${provider} in the environment`;
      skipped.push({ name: `${provider}/${model}`, reason });
    } else {
      providers.push(adapter);
    }
  }
  return { providers, skipped: [...skipped, ...localSkip(local)] };
}
