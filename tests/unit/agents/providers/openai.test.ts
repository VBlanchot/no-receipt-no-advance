import { describe, expect, it } from "vitest";

import { openaiProvider } from "@/agents/providers/openai";

import { assessmentJson } from "../../../fixtures/batipro";
import { chatCompletion } from "../../../fixtures/chat-completion";
import {
  answering,
  itFailsLikeEveryAdapter,
  itNeverShowsTheKey,
  request,
  sentBy,
} from "../../../fixtures/provider-call";

const API_KEY = "sk-proj-test-0123456789";
const TEXT = JSON.stringify(assessmentJson);

function terra(fetchFn: typeof fetch) {
  return openaiProvider({ apiKey: API_KEY, model: "gpt-6.1-terra", fetch: fetchFn });
}

// The shape shared with Mistral is checked in chat-completions.test.ts: here, what is OpenAI's own.
describe("openaiProvider", () => {
  const sentBody = () => sentBy(terra, chatCompletion(TEXT));

  it("names the provider and the model it is bound to", () => {
    expect(terra(answering(200, chatCompletion(TEXT)))).toMatchObject({
      provider: "openai",
      model: "gpt-6.1-terra",
    });
  });

  it("posts to OpenAI's Chat Completions with the key as a bearer token", async () => {
    const { url, init } = await sentBody();

    expect(url).toBe("https://api.openai.com/v1/chat/completions");
    expect(init).toMatchObject({ headers: { authorization: `Bearer ${API_KEY}` } });
  });

  it("asks GPT-6.1 Terra for a low reasoning effort and a schema-bound answer", async () => {
    const { body } = await sentBody();

    expect(body).toMatchObject({
      model: "gpt-6.1-terra",
      reasoning_effort: "low",
      response_format: { type: "json_schema", json_schema: { strict: true } },
    });
  });

  it.each(["temperature", "top_p", "logprobs", "top_logprobs"])(
    "never sends %s: the API refuses it while the model reasons",
    async (field) => {
      const { body } = await sentBody();

      expect(body).not.toHaveProperty(field);
    },
  );

  it("returns the JSON text and the token usage of the documented answer", async () => {
    expect(await terra(answering(200, chatCompletion(TEXT))).complete(request)).toEqual({
      text: TEXT,
      inputTokens: 2095,
      outputTokens: 503,
    });
  });

  it("fails with no answer on a refusal, and reports the tokens it was billed", async () => {
    const message = { role: "assistant", content: null, refusal: "I cannot assess this." };
    const refused = chatCompletion(null, { message });

    await expect(terra(answering(200, refused)).complete(request)).rejects.toMatchObject({
      kind: "no-answer",
      usage: { inputTokens: 2095, outputTokens: 503 },
    });
  });

  it.each([
    [400, "invalid_request_error"],
    [401, "invalid_api_key"],
    [429, "rate_limit_exceeded"],
    [500, "server_error"],
  ])("fails as an HTTP error on %d %s", async (status, type) => {
    const body = { error: { message: "Refused.", type, param: null, code: null } };

    await expect(terra(answering(status, body)).complete(request)).rejects.toMatchObject({
      name: "ProviderError",
      kind: "http",
      message: expect.stringMatching(new RegExp(`^HTTP ${status}: .*${type}`)),
    });
  });

  itFailsLikeEveryAdapter(terra);
  itNeverShowsTheKey(terra, API_KEY);
});
