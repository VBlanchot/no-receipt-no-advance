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
