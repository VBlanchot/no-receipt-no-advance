import { describe, expect, it } from "vitest";

import { ollamaProvider } from "@/agents/providers/ollama";
import { RiskAssessment } from "@/domain/entities";

import { assessmentJson } from "../../../fixtures/batipro";
import {
  answering,
  itFailsLikeEveryAdapter,
  keywordsOf,
  request,
  sentBy,
} from "../../../fixtures/provider-call";

/** The documented /api/chat answer (EXTERNAL-APIS.md, section 4.5), carrying our JSON. */
function chatResponse(patch: Record<string, unknown> = {}) {
  return {
    model: "llama3.1",
    created_at: "2024-12-06T00:46:58.265747Z",
    message: { role: "assistant", content: JSON.stringify(assessmentJson) },
    done_reason: "stop",
    done: true,
    total_duration: 2254970291,
    load_duration: 574751416,
    prompt_eval_count: 34,
    prompt_eval_duration: 1502000000,
    eval_count: 12,
    eval_duration: 175000000,
    ...patch,
  };
}

function llama(fetchFn: typeof fetch) {
  return ollamaProvider({ model: "llama3.1", fetch: fetchFn });
}

describe("ollamaProvider, the request", () => {
  const sentBody = () => sentBy(llama, chatResponse());

  it("names the provider and the model it is bound to", () => {
    expect(llama(answering(200, chatResponse()))).toMatchObject({
      provider: "ollama",
      model: "llama3.1",
    });
  });

  it("posts to the local server, with no key: nothing leaves the machine", async () => {
    const { url, init } = await sentBody();

    expect(url).toBe("http://localhost:11434/api/chat");
    expect(init).toMatchObject({ method: "POST" });
    expect(init?.headers).toEqual({ "content-type": "application/json" });
  });

  it("sends the model, a system message and a user message, and asks for one whole answer", async () => {
    const { body } = await sentBody();

    expect(body).toMatchObject({
      model: "llama3.1",
      messages: [
        { role: "system", content: request.system },
        { role: "user", content: request.user },
      ],
      stream: false,
    });
  });

  it("asks for a temperature of 0, which a local model accepts", async () => {
    const { body } = await sentBody();

    expect(body.options).toEqual({ temperature: 0 });
  });

  it("gives the schema itself as the format, with only the keywords the guide shows", async () => {
    const { body } = await sentBody();

    expect(body.format).toMatchObject({
      type: "object",
      required: Object.keys(RiskAssessment.shape),
      properties: { decision: { type: "string", enum: ["grant", "refuse"] } },
    });
    expect(keywordsOf(body.format)).toEqual(["enum", "items", "properties", "required", "type"]);
  });
});

describe("ollamaProvider, the answer", () => {
  it("returns the JSON text and the token counts", async () => {
    expect(await llama(answering(200, chatResponse())).complete(request)).toEqual({
      text: JSON.stringify(assessmentJson),
      inputTokens: 34,
      outputTokens: 12,
    });
  });

  it("reads an absent prompt counter as zero: a cached prompt is not counted again", async () => {
    const body = chatResponse({ prompt_eval_count: undefined });

    const completion = await llama(answering(200, body)).complete(request);

    expect(completion).toMatchObject({ inputTokens: 0, outputTokens: 12 });
  });
});

describe("ollamaProvider, failures", () => {
  it("fails as an HTTP error when the model is not installed", async () => {
    const body = { error: "model 'no-such-model:latest' not found" };

    await expect(llama(answering(404, body)).complete(request)).rejects.toMatchObject({
      name: "ProviderError",
      kind: "http",
      message: expect.stringMatching(/^HTTP 404: .*not found/),
    });
  });

  it.each([
    ["no message", chatResponse({ message: undefined })],
    ["no output counter", chatResponse({ eval_count: undefined })],
    ["a negative token count", chatResponse({ eval_count: -1 })],
    ["a fractional token count", chatResponse({ prompt_eval_count: 1.5 })],
    ["another API's shape", { choices: [{ message: { content: "{}" } }] }],
  ])("fails as malformed on a 2xx body with %s", async (_case, body) => {
    await expect(llama(answering(200, body)).complete(request)).rejects.toMatchObject({
      name: "ProviderError",
      kind: "malformed",
      usage: undefined,
    });
  });

  it.each([
    ["an answer cut at the output limit", chatResponse({ done_reason: "length" }), "length"],
    ["an answer with no stated end", chatResponse({ done_reason: undefined }), "undefined"],
  ])("fails with no answer on %s, and reports the tokens", async (_case, body, why) => {
    await expect(llama(answering(200, body)).complete(request)).rejects.toMatchObject({
      name: "ProviderError",
      kind: "no-answer",
      message: expect.stringContaining(`stop reason: ${why}`),
      usage: { inputTokens: 34, outputTokens: 12 },
    });
  });

  itFailsLikeEveryAdapter(llama);
});
