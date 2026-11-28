import { z } from "zod";

import { costMicroUsd } from "@/agents/pricing";
import {
  type Completion,
  type CompletionRequest,
  type ProviderAdapter,
  ProviderError,
  type TokenUsage,
} from "@/agents/providers/provider";

/**
 * The single entry point to a model. Every answer says where it comes from:
 *
 *   seed           no provider is chosen, or the chosen one lacks its API key (see
 *                  providers/from-env.ts): the frozen answer, at no cost
 *   live           the provider answered and the Zod schema accepted the answer
 *   seed-fallback  the provider was asked, or should have been, and the frozen answer is used
 *                  instead; `failure` says why, so a fallback is never silent
 *
 * A fallback keeps the name of the model that failed and the tokens it billed, if any: the cost
 * counter must show what was spent, not what was useful.
 */

interface Prompt {
  readonly system: string;
  readonly user: string;
}

interface ReasonTask<T> {
  readonly prompt: Prompt;
  /** One schema for both sides: it tells the provider the shape, then validates what comes back. */
  readonly schema: z.ZodType<T>;
  /** The frozen answer used when no model can answer. */
  readonly seed: T;
  readonly provider: ProviderAdapter | null;
}

interface ModelRef {
  readonly provider: string;
  readonly name: string;
}

/** What one model call cost: the tokens the provider billed and their price in micro-USD. */
export interface Usage extends TokenUsage {
  readonly costMicroUsd: number;
}

type Reasoning<T> = { output: T; model: ModelRef; usage: Usage } & (
  { source: "seed" | "live" } | { source: "seed-fallback"; failure: string }
);

const SEED_MODEL: ModelRef = { provider: "seed", name: "seed" };
const NO_USAGE: Usage = { inputTokens: 0, outputTokens: 0, costMicroUsd: 0 };

/**
 * Above 100 000 prompt tokens Claude Haiku 5.5 bills the whole request five times more (see
 * pricing.ts). One budget for every model keeps the model comparison fair.
 */
export const MAX_PROMPT_TOKENS = 100_000;

/**
 * A ceiling, not a count: a token covers at least one byte of text, so no tokenizer can produce
 * more tokens than the request has UTF-8 bytes. Rules of thumb such as "four characters per token"
 * are not safe here: they vary with the language and the model (Haiku 5.5 counts about 30 % more
 * tokens than its predecessor for the same text).
 */
export function estimatePromptTokens(request: CompletionRequest): number {
  return (
    Buffer.byteLength(request.system) +
    Buffer.byteLength(request.user) +
    Buffer.byteLength(JSON.stringify(request.schema))
  );
}

/**
 * Over the budget the request is refused, not shortened: cutting text here would silently drop
 * evidence from a credit decision. The caller knows which research text can be trimmed, and can
 * measure it with estimatePromptTokens before asking.
 */
function assertWithinBudget(request: CompletionRequest): void {
  const estimate = estimatePromptTokens(request);
  if (estimate > MAX_PROMPT_TOKENS) {
    throw new RangeError(
      `The prompt is estimated at ${estimate} tokens, over the budget of ${MAX_PROMPT_TOKENS}.`,
    );
  }
}

function priced(model: ModelRef, tokens: TokenUsage): Usage {
  const { inputTokens, outputTokens } = tokens;
  const call = { provider: model.provider, model: model.name, inputTokens, outputTokens };
  return { inputTokens, outputTokens, costMicroUsd: costMicroUsd(call) };
}

async function askProvider<T>(provider: ProviderAdapter, task: ReasonTask<T>): Promise<Completion> {
  const request = { ...task.prompt, schema: z.toJSONSchema(task.schema) };
  assertWithinBudget(request);
  return provider.complete(request);
}

/** The call was billed even though its answer is unusable: the error carries the tokens. */
function invalidOutput(message: string, completion: Completion): ProviderError {
  const { inputTokens, outputTokens } = completion;
  return new ProviderError("invalid-output", message, { inputTokens, outputTokens });
}

function parseJson(completion: Completion): unknown {
  try {
    return JSON.parse(completion.text);
  } catch {
    throw invalidOutput("The model answer is not valid JSON.", completion);
  }
}

/** No provider enforces every constraint (ranges, formats): the Zod schema has the last word. */
function validated<T>(schema: z.ZodType<T>, completion: Completion): T {
  const parsed = schema.safeParse(parseJson(completion));
  if (!parsed.success) {
    throw invalidOutput(
      `The model answer does not match the schema: ${z.prettifyError(parsed.error)}`,
      completion,
    );
  }
  return parsed.data;
}

function spentBeforeFailing(model: ModelRef, error: unknown): Usage {
  return error instanceof ProviderError && error.usage !== undefined
    ? priced(model, error.usage)
    : NO_USAGE;
}

export async function reason<T>(task: ReasonTask<T>): Promise<Reasoning<T>> {
  const { provider, seed } = task;
  if (provider === null) {
    return { output: seed, source: "seed", model: SEED_MODEL, usage: NO_USAGE };
  }
  const model = { provider: provider.provider, name: provider.model };
  try {
    // Pricing zero tokens throws for a model with no price: no call whose cost cannot be told.
    priced(model, NO_USAGE);
    const completion = await askProvider(provider, task);
    const output = validated(task.schema, completion);
    return { output, source: "live", model, usage: priced(model, completion) };
  } catch (error) {
    return {
      output: seed,
      source: "seed-fallback",
      model,
      usage: spentBeforeFailing(model, error),
      failure: error instanceof Error ? error.message : String(error),
    };
  }
}
