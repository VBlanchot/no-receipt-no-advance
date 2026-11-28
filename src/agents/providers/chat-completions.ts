import { z } from "zod";

import {
  type JsonApi,
  jsonApiProvider,
  type KeyedAccess,
  TokenCount,
} from "@/agents/providers/json-api";
import { CORE_KEYWORDS, keepKeywords } from "@/agents/providers/json-schema";
import type { CompletionRequest, ProviderAdapter } from "@/agents/providers/provider";

/**
 * The Chat Completions shape: the same request, the same answer and the same token counters at
 * every vendor that serves it. Written once here, so a vendor's adapter only holds what is its own.
 */

interface Vendor {
  readonly provider: string;
  readonly url: string;
  /**
   * The request fields that keep this vendor's answer stable and short. There is no portable one:
   * a temperature of 0 is accepted by some models and refused by others.
   */
  readonly stability: Readonly<Record<string, unknown>>;
}

/** The API wants the schema named. The name changes nothing in the answer. */
const SCHEMA_NAME = "answer";
/** Strict mode needs every object closed, hence additionalProperties on top of the core. */
const SUPPORTED_KEYWORDS = new Set([...CORE_KEYWORDS, "additionalProperties"]);

const ChatCompletion = z.object({
  choices: z.array(
    z.object({
      message: z.object({ content: z.string().nullish(), refusal: z.string().nullish() }),
      finish_reason: z.string().nullish(),
    }),
  ),
  usage: z.object({ prompt_tokens: TokenCount, completion_tokens: TokenCount }),
});
type ChatCompletion = z.infer<typeof ChatCompletion>;

/** A system message, then a user message: the conversation format Ollama takes as well. */
export function chatMessages(request: CompletionRequest) {
  return [
    { role: "system", content: request.system },
    { role: "user", content: request.user },
  ];
}

function chatCompletionsApi(vendor: Vendor): JsonApi<ChatCompletion> {
  return {
    provider: vendor.provider,
    finished: "stop",
    response: ChatCompletion,
    body: (model, request) => ({
      model,
      ...vendor.stability,
      messages: chatMessages(request),
      response_format: {
        type: "json_schema",
        json_schema: {
          name: SCHEMA_NAME,
          strict: true,
          schema: keepKeywords(request.schema, SUPPORTED_KEYWORDS),
        },
      },
    }),
    answer({ choices, usage }) {
      const choice = choices[0];
      return {
        text: choice?.message.content,
        // A refusal has its own field and still finishes with "stop": it is checked first.
        stopReason: choice?.message.refusal ? "refusal" : choice?.finish_reason,
        tokens: { inputTokens: usage.prompt_tokens, outputTokens: usage.completion_tokens },
      };
    },
  };
}

export function chatCompletionsProvider(vendor: Vendor, access: KeyedAccess): ProviderAdapter {
  return jsonApiProvider(chatCompletionsApi(vendor), {
    ...access,
    url: vendor.url,
    headers: { authorization: `Bearer ${access.apiKey}` },
  });
}
