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
 * Google Gemini over plain fetch, on the generateContent endpoint. Shapes read on 2026-11-28 in
 * aistudio.google.com/api-reference/generate-content.md and /docs/structured-output.md.
 */

const MODELS_URL = "https://generativelanguage.googleapis.com/v1beta/models";
/** The guide shows no other keyword and lists none as supported, so nothing more is sent. */
const SUPPORTED_KEYWORDS = new Set<string>(CORE_KEYWORDS);

const GenerateContentResponse = z.object({
  // Absent when the prompt itself is blocked: the request is still counted in usageMetadata.
  candidates: z
    .array(
      z.object({
        content: z.object({ parts: z.array(z.object({ text: z.string().optional() })) }).optional(),
        finishReason: z.string().optional(),
      }),
    )
    .optional(),
  usageMetadata: z.object({
    promptTokenCount: TokenCount,
    // The API may leave out a counter that is zero.
    candidatesTokenCount: TokenCount.default(0),
    thoughtsTokenCount: TokenCount.default(0),
  }),
});
type GenerateContentResponse = z.infer<typeof GenerateContentResponse>;

/**
 * No temperature, topP or topK: Gemini 3.8 ignores them and later generations answer 400. The
 * schema goes in `responseJsonSchema`, the field the reference names in place of the older
 * `responseSchema`. Thinking is low because its tokens are billed as output.
 */
function requestBody(request: CompletionRequest) {
  return {
    systemInstruction: { parts: [{ text: request.system }] },
    contents: [{ role: "user", parts: [{ text: request.user }] }],
    generationConfig: {
      responseMimeType: "application/json",
      responseJsonSchema: keepKeywords(request.schema, SUPPORTED_KEYWORDS),
      thinkingConfig: { thinkingLevel: "low" },
    },
  };
}

const GENERATE_CONTENT_API: JsonApi<GenerateContentResponse> = {
  provider: "google",
  finished: "STOP",
  response: GenerateContentResponse,
  // The model is named in the URL, not in the body.
  body: (_model, request) => requestBody(request),
  answer({ candidates, usageMetadata: usage }) {
    const candidate = candidates?.[0];
    return {
      // One answer can be split over several parts, and a part can hold something else than text.
      text: candidate?.content?.parts.map((part) => part.text ?? "").join(""),
      stopReason: candidate?.finishReason,
      tokens: {
        inputTokens: usage.promptTokenCount,
        // The output price "includes thinking tokens", which have their own counter.
        outputTokens: usage.candidatesTokenCount + usage.thoughtsTokenCount,
      },
    };
  },
};

export function googleProvider(access: KeyedAccess): ProviderAdapter {
  return jsonApiProvider(GENERATE_CONTENT_API, {
    ...access,
    url: `${MODELS_URL}/${access.model}:generateContent`,
    headers: { "x-goog-api-key": access.apiKey },
  });
}
