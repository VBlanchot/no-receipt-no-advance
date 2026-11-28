import { chatCompletionsProvider } from "@/agents/providers/chat-completions";
import type { KeyedAccess } from "@/agents/providers/json-api";
import type { ProviderAdapter } from "@/agents/providers/provider";

/**
 * Mistral over plain fetch. Its chat endpoint takes and returns the Chat Completions shape.
 * Shapes read on 2026-11-28 in docs.mistral.ai/llms/api/endpoint/chat/llms.txt and
 * /llms/inference/conversations/structured-output/custom/llms.txt.
 */
const MISTRAL = {
  provider: "mistral",
  url: "https://api.mistral.ai/v1/chat/completions",
  /**
   * Mistral accepts a temperature of 0, the lowest of the range its guide recommends. The guide
   * warns that answers can still vary slightly: the schema, not the temperature, is the guarantee.
   */
  stability: { temperature: 0 },
};

export function mistralProvider(access: KeyedAccess): ProviderAdapter {
  return chatCompletionsProvider(MISTRAL, access);
}
