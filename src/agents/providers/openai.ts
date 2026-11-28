import { chatCompletionsProvider } from "@/agents/providers/chat-completions";
import type { KeyedAccess } from "@/agents/providers/json-api";
import type { ProviderAdapter } from "@/agents/providers/provider";

/**
 * OpenAI over plain fetch, on Chat Completions: the simplest endpoint that takes a JSON Schema.
 * Shapes read on 2026-11-28 in developers.openai.com/api/docs/guides/structured-outputs and
 * /api/reference/resources/chat/subresources/completions/methods/create.
 */
const OPENAI = {
  provider: "openai",
  url: "https://api.openai.com/v1/chat/completions",
  /**
   * No temperature: GPT-6.1 refuses it unless reasoning is switched off. Effort is low because
   * the task is a short structured judgement, and reasoning tokens are billed as output.
   */
  stability: { reasoning_effort: "low" },
};

export function openaiProvider(access: KeyedAccess): ProviderAdapter {
  return chatCompletionsProvider(OPENAI, access);
}
