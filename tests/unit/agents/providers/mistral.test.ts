import { describe, expect, it } from "vitest";

import { mistralProvider } from "@/agents/providers/mistral";

import { assessmentJson } from "../../../fixtures/batipro";
import { chatCompletion } from "../../../fixtures/chat-completion";
import {
  answering,
  itFailsLikeEveryAdapter,
  itNeverShowsTheKey,
  request,
  sentBy,
} from "../../../fixtures/provider-call";

const API_KEY = "mistral-test-0123456789";
const TEXT = JSON.stringify(assessmentJson);
/** Mistral's answer has no `refusal` field (EXTERNAL-APIS.md, section 4.4). */
const ANSWER = chatCompletion(TEXT, { message: { role: "assistant", content: TEXT } });

function small(fetchFn: typeof fetch) {
  return mistralProvider({ apiKey: API_KEY, model: "mistral-small-2603", fetch: fetchFn });
}

// The shape shared with OpenAI is checked in chat-completions.test.ts: here, what is Mistral's own.
describe("mistralProvider", () => {
  const sentBody = () => sentBy(small, ANSWER);

  it("names the provider and the model it is bound to", () => {
    expect(small(answering(200, ANSWER))).toMatchObject({
      provider: "mistral",
      model: "mistral-small-2603",
    });
  });

  it("posts to Mistral's Chat Completions with the key as a bearer token", async () => {
    const { url, init } = await sentBody();

    expect(url).toBe("https://api.mistral.ai/v1/chat/completions");
    expect(init).toMatchObject({ headers: { authorization: `Bearer ${API_KEY}` } });
  });

  it("asks Mistral Small 4 for a temperature of 0 and a schema-bound answer", async () => {
    const { body } = await sentBody();

    expect(body).toMatchObject({
      model: "mistral-small-2603",
      temperature: 0,
      response_format: { type: "json_schema", json_schema: { strict: true } },
    });
  });

  it("does not send OpenAI's reasoning effort, which is not a Mistral field", async () => {
    const { body } = await sentBody();

    expect(body).not.toHaveProperty("reasoning_effort");
  });

  it("returns the JSON text and the token usage", async () => {
    expect(await small(answering(200, ANSWER)).complete(request)).toEqual({
      text: TEXT,
      inputTokens: 2095,
      outputTokens: 503,
    });
  });

  it("fails with no answer when the answer is cut, and reports the tokens it was billed", async () => {
    const cut = chatCompletion('{"decision":', { finish_reason: "length" });

    await expect(small(answering(200, cut)).complete(request)).rejects.toMatchObject({
      kind: "no-answer",
      message: expect.stringContaining("length"),
      usage: { inputTokens: 2095, outputTokens: 503 },
    });
  });

  it.each([401, 422, 429, 500])("fails as an HTTP error on %d", async (status) => {
    const body = { message: "Refused.", request_id: "req_01" };

    await expect(small(answering(status, body)).complete(request)).rejects.toMatchObject({
      name: "ProviderError",
      kind: "http",
      message: expect.stringMatching(new RegExp(`^HTTP ${status}: .*Refused`)),
    });
  });

  itFailsLikeEveryAdapter(small);
  itNeverShowsTheKey(small, API_KEY);
});
