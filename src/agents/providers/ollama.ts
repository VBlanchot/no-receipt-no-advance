import { z } from "zod";

import { chatMessages } from "@/agents/providers/chat-completions";
import {
  type JsonApi,
  jsonApiProvider,
  type ModelAccess,
  TokenCount,
} from "@/agents/providers/json-api";
import { CORE_KEYWORDS, keepKeywords } from "@/agents/providers/json-schema";
import type { ProviderAdapter } from "@/agents/providers/provider";

/**
 * Ollama over plain fetch: a model that runs on this machine, with no key and no bill. Shapes
 * read on 2026-11-28 in github.com/ollama/ollama/blob/main/docs/api.md and
 * docs.ollama.com/capabilities/structured-outputs.md.
 */

/** Where Ollama listens once installed. The invoice text never leaves the machine. */
const CHAT_URL = "http://localhost:11434/api/chat";
/** The guide's examples show no other keyword, so nothing more is sent. */
const SUPPORTED_KEYWORDS = new Set<string>(CORE_KEYWORDS);

const ChatResponse = z.object({
  message: z.object({ content: z.string() }),
  done_reason: z.string().optional(),
  // Left out when the prompt is served from the model's cache.
  prompt_eval_count: TokenCount.default(0),
  eval_count: TokenCount,
});
type ChatResponse = z.infer<typeof ChatResponse>;

const CHAT_API: JsonApi<ChatResponse> = {
  provider: "ollama",
  finished: "stop",
  response: ChatResponse,
  body: (model, request) => ({
    model,
    messages: chatMessages(request),
    // Streaming is the default: without this the answer comes as lines, not as one JSON.
    stream: false,
    format: keepKeywords(request.schema, SUPPORTED_KEYWORDS),
    options: { temperature: 0 },
  }),
  answer: (response) => ({
    text: response.message.content,
    stopReason: response.done_reason,
    tokens: { inputTokens: response.prompt_eval_count, outputTokens: response.eval_count },
  }),
};

export function ollamaProvider(access: ModelAccess): ProviderAdapter {
  // No header: a local server asks for no key.
  return jsonApiProvider(CHAT_API, { ...access, url: CHAT_URL, headers: {} });
}
