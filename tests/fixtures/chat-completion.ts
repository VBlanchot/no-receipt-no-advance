/**
 * The documented Chat Completions answer (EXTERNAL-APIS.md, section 4.3), carrying `content`.
 * OpenAI and Mistral both answer in this shape. `patch` overrides fields of the single choice.
 */
export function chatCompletion(content: unknown, patch: Record<string, unknown> = {}) {
  return {
    id: "chatcmpl-B9MBs8CjcvOU2jLn4n570S5qMJKcT",
    object: "chat.completion",
    created: 1741569952,
    model: "gpt-6.1-terra",
    choices: [
      {
        index: 0,
        message: { role: "assistant", content, refusal: null },
        finish_reason: "stop",
        ...patch,
      },
    ],
    usage: {
      prompt_tokens: 2095,
      completion_tokens: 503,
      total_tokens: 2598,
      prompt_tokens_details: { cached_tokens: 0 },
      completion_tokens_details: { reasoning_tokens: 0 },
    },
  };
}
