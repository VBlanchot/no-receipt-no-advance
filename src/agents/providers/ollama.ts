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
import { fetchJson, type SourceResult } from "@/agents/research/fetch-json";

/**
 * Ollama over plain fetch: a model that runs on this machine, with no key and no bill. Shapes
 * read on 2026-11-28 in github.com/ollama/ollama/blob/main/docs/api.md and
 * docs.ollama.com/capabilities/structured-outputs.md.
 */

/** Where Ollama listens once installed. The invoice text never leaves the machine. */
const OLLAMA_URL = "http://localhost:11434";
const CHAT_URL = `${OLLAMA_URL}/api/chat`;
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

/** GET /api/tags, as Ollama 0.40.18 answered it on this machine on 2026-11-28. */
const PulledModels = z.object({
  models: z.array(
    z.object({
      name: z.string(),
      // An older server does not say what a model can do: such a model is then not counted as a
      // chat model, since asking an embedding model for an answer can only fail.
      capabilities: z.array(z.string()).default([]),
    }),
  ),
});

/**
 * The pulled models that can answer a prompt. Nothing can be compared or demonstrated on a
 * machine that only holds an embedding model, and a server that is not running is a failure the
 * caller can tell from an empty list.
 */
export async function installedChatModels(fetchFn: typeof fetch): Promise<SourceResult<string[]>> {
  const pulled = await fetchJson(fetchFn, `${OLLAMA_URL}/api/tags`, PulledModels);
  if (!pulled.ok) {
    return pulled;
  }
  const chatModels = pulled.value.models.filter(({ capabilities }) =>
    capabilities.includes("completion"),
  );
  return { ok: true, value: chatModels.map(({ name }) => name) };
}
