import { anthropicProvider } from "@/agents/providers/anthropic";
import { googleProvider } from "@/agents/providers/google";
import type { KeyedAccess } from "@/agents/providers/json-api";
import { mistralProvider } from "@/agents/providers/mistral";
import { ollamaProvider } from "@/agents/providers/ollama";
import { openaiProvider } from "@/agents/providers/openai";
import type { ProviderAdapter } from "@/agents/providers/provider";
import type { Env } from "@/infrastructure/config/env";

type AiProvider = NonNullable<Env["AI_PROVIDER"]>;

/**
 * Only Anthropic has a default: Claude Haiku 5.5 is the cheapest model of our price survey. For
 * any other provider the model is a choice the operator must make, never a guess of ours.
 */
const DEFAULT_MODEL: Partial<Record<AiProvider, string>> = { anthropic: "claude-haiku-5-5" };

/** The model the environment asks for, or null when no provider is set: the seed answers then. */
export function configuredModel(
  env: Pick<Env, "AI_PROVIDER" | "AI_MODEL">,
): { provider: AiProvider; name: string } | null {
  const provider = env.AI_PROVIDER;
  if (provider === undefined) {
    return null;
  }
  const name = env.AI_MODEL ?? DEFAULT_MODEL[provider];
  if (name === undefined) {
    throw new Error(`AI_MODEL is required when AI_PROVIDER is ${provider}: it has no default.`);
  }
  return { provider, name };
}

/** Builds the adapter of one provider, or null when it needs a key and has none. */
type AdapterFactory = (env: Env, model: string, fetchFn: typeof fetch) => ProviderAdapter | null;

/**
 * A hosted provider is usable only with its own key. Each one reads a single variable, so the
 * key of another provider is never sent to it.
 */
function keyed(
  keyName: Extract<keyof Env, `${string}_API_KEY`>,
  build: (access: KeyedAccess) => ProviderAdapter,
): AdapterFactory {
  return (env, model, fetchFn) => {
    const apiKey = env[keyName];
    return apiKey === undefined ? null : build({ apiKey, model, fetch: fetchFn });
  };
}

/** One entry per value of AI_PROVIDER: the type refuses a provider that has no adapter. */
const ADAPTERS: Record<AiProvider, AdapterFactory> = {
  anthropic: keyed("ANTHROPIC_API_KEY", anthropicProvider),
  google: keyed("GOOGLE_API_KEY", googleProvider),
  openai: keyed("OPENAI_API_KEY", openaiProvider),
  mistral: keyed("MISTRAL_API_KEY", mistralProvider),
  // A local model has no key to miss: choosing it is enough.
  ollama: (_env, model, fetchFn) => ollamaProvider({ model, fetch: fetchFn }),
};

/**
 * The provider to hand to reason(), built once at the composition root from AI_PROVIDER, AI_MODEL
 * and the key of that provider.
 *
 * Null means "answer from the seed": no provider is chosen, or the chosen one is hosted and its
 * key is missing. So the app runs offline with an empty `.env`, and reason() reports the source
 * as "seed", never as a live answer.
 */
export function providerFromEnv(env: Env, fetchFn: typeof fetch): ProviderAdapter | null {
  const model = configuredModel(env);
  return model === null ? null : ADAPTERS[model.provider](env, model.name, fetchFn);
}
