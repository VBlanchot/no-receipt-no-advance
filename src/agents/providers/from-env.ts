import { anthropicProvider } from "@/agents/providers/anthropic";
import { googleProvider } from "@/agents/providers/google";
import type { KeyedAccess } from "@/agents/providers/json-api";
import { mistralProvider } from "@/agents/providers/mistral";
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

/** Builds the adapter of one provider, or null when its key is missing. */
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

const ADAPTERS: Partial<Record<AiProvider, AdapterFactory>> = {
  anthropic: keyed("ANTHROPIC_API_KEY", anthropicProvider),
  google: keyed("GOOGLE_API_KEY", googleProvider),
  openai: keyed("OPENAI_API_KEY", openaiProvider),
  mistral: keyed("MISTRAL_API_KEY", mistralProvider),
};

/**
 * The provider to hand to reason(), built once at the composition root. Null means "answer from
 * the seed": no provider chosen, or no key for it, so the app runs offline with an empty `.env`.
 * A provider that is named but has no adapter is a configuration error and says so: falling back
 * to the seed there would hide a typo behind a working demo.
 */
export function providerFromEnv(env: Env, fetchFn: typeof fetch): ProviderAdapter | null {
  const model = configuredModel(env);
  if (model === null) {
    return null;
  }
  const adapter = ADAPTERS[model.provider];
  if (adapter === undefined) {
    throw new Error(`AI_PROVIDER is ${model.provider}, which has no adapter.`);
  }
  return adapter(env, model.name, fetchFn);
}
