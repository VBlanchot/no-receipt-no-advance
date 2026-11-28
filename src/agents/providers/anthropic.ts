import { z } from "zod";

import { postJson } from "@/agents/providers/http";
import { keepKeywords } from "@/agents/providers/json-schema";
import {
  type Completion,
  type CompletionRequest,
  type ProviderAdapter,
  ProviderError,
  type TokenUsage,
} from "@/agents/providers/provider";

/**
 * Anthropic Messages API over plain fetch: one request, one JSON answer constrained by a schema.
 * Shapes read on 2026-11-28 in platform.claude.com/docs/en/api/messages/create and
 * /docs/en/build-with-claude/structured-outputs.
 */

const MESSAGES_URL = "https://api.anthropic.com/v1/messages";
const API_VERSION = "2026-10-21";
/**
 * A ceiling, not a target. Thinking is on by default and counts towards it, so a tight limit can
 * end the answer before any text; a cut-off answer is useless and still billed.
 */
const MAX_OUTPUT_TOKENS = 16_000;
/** What the structured-outputs guide lists as supported, limited to what our schemas use. */
const SUPPORTED_KEYWORDS = new Set([
  "type",
  "properties",
  "required",
  "additionalProperties",
  "items",
  "enum",
  "format",
]);

const TokenCount = z.int().min(0);
const MessagesResponse = z.object({
  content: z.array(z.object({ type: z.string(), text: z.string().optional() })),
  stop_reason: z.string().nullable(),
  usage: z.object({
    input_tokens: TokenCount,
    output_tokens: TokenCount,
    cache_creation_input_tokens: TokenCount.nullish(),
    cache_read_input_tokens: TokenCount.nullish(),
  }),
});
type MessagesResponse = z.infer<typeof MessagesResponse>;

interface AnthropicConfig {
  readonly apiKey: string;
  readonly model: string;
  readonly fetch: typeof fetch;
}

/**
 * No temperature, top_p or top_k: this API version answers 400 to them. The answer is kept stable
 * by the schema instead. Effort is low because the task is a short structured judgement, and
 * thinking tokens are billed as output.
 */
function requestBody(model: string, request: CompletionRequest) {
  return {
    model,
    max_tokens: MAX_OUTPUT_TOKENS,
    system: request.system,
    messages: [{ role: "user", content: request.user }],
    output_config: {
      effort: "low",
      format: { type: "json_schema", schema: keepKeywords(request.schema, SUPPORTED_KEYWORDS) },
    },
  };
}

/** The prompt is every input token, cache writes and reads included: that sum sets the price tier. */
function tokensOf(usage: MessagesResponse["usage"]): TokenUsage {
  const cached = (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0);
  return { inputTokens: usage.input_tokens + cached, outputTokens: usage.output_tokens };
}

function completionOf(body: unknown): Completion {
  const message = MessagesResponse.safeParse(body);
  if (!message.success) {
    throw new ProviderError("malformed", "The response is not a Messages API message.");
  }
  const { content, stop_reason: stopReason, usage } = message.data;
  const tokens = tokensOf(usage);
  // By type, not by position: the answer can start with thinking blocks.
  const text = content.find((block) => block.type === "text")?.text;
  // "refusal" and "max_tokens" answer HTTP 200 with a text that may not follow the schema.
  if (stopReason !== "end_turn" || text === undefined) {
    const reason = `The model gave no complete answer (stop_reason: ${stopReason}).`;
    throw new ProviderError("no-answer", reason, tokens);
  }
  return { text, ...tokens };
}

export function anthropicProvider(config: AnthropicConfig): ProviderAdapter {
  return {
    provider: "anthropic",
    model: config.model,
    async complete(request) {
      const body = await postJson(config.fetch, {
        url: MESSAGES_URL,
        headers: {
          "x-api-key": config.apiKey,
          "anthropic-version": API_VERSION,
          "content-type": "application/json",
        },
        body: requestBody(config.model, request),
        secret: config.apiKey,
      });
      return completionOf(body);
    },
  };
}
