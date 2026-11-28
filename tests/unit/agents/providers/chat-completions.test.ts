import { describe, expect, it } from "vitest";

import { chatCompletionsProvider } from "@/agents/providers/chat-completions";
import { RiskAssessment } from "@/domain/entities";

import { assessmentJson } from "../../../fixtures/batipro";
import { chatCompletion } from "../../../fixtures/chat-completion";
import {
  answering,
  itFailsLikeEveryAdapter,
  itNeverShowsTheKey,
  keywordsOf,
  request,
  sentBy,
} from "../../../fixtures/provider-call";

const API_KEY = "sk-acme-test-0123456789";
const URL = "https://api.acme.test/v1/chat/completions";
const TEXT = JSON.stringify(assessmentJson);

/** A vendor that only exists here: what is checked is the shape OpenAI and Mistral share. */
function acme(fetchFn: typeof fetch) {
  return chatCompletionsProvider(
    { provider: "acme", url: URL, stability: { steadiness: "high" } },
    { apiKey: API_KEY, model: "acme-1", fetch: fetchFn },
  );
}

describe("chatCompletionsProvider, the request", () => {
  const sentBody = () => sentBy(acme, chatCompletion(TEXT));

  it("names the vendor and the model it is bound to", () => {
    expect(acme(answering(200, chatCompletion(TEXT)))).toMatchObject({
      provider: "acme",
      model: "acme-1",
    });
  });

  it("posts to the vendor's URL with the key as a bearer token", async () => {
    const { url, init } = await sentBody();

    expect(url).toBe(URL);
    expect(init).toMatchObject({
      method: "POST",
      headers: { authorization: `Bearer ${API_KEY}`, "content-type": "application/json" },
    });
  });

  it("sends the model, a system message, a user message and the vendor's stability fields", async () => {
    const { body } = await sentBody();

    expect(body).toMatchObject({
      model: "acme-1",
      steadiness: "high",
      messages: [
        { role: "system", content: request.system },
        { role: "user", content: request.user },
      ],
    });
  });

  it("asks for JSON that follows the schema strictly, every object closed", async () => {
    const { body } = await sentBody();

    expect(body.response_format).toMatchObject({
      type: "json_schema",
      json_schema: {
        name: expect.stringMatching(/^\w+$/),
        strict: true,
        schema: {
          type: "object",
          additionalProperties: false,
          required: Object.keys(RiskAssessment.shape),
          properties: {
            decision: { type: "string", enum: ["grant", "refuse"] },
            findings: { items: { type: "object", additionalProperties: false } },
          },
        },
      },
    });
  });

  it("sends only the schema keywords strict mode is documented with", async () => {
    const { body } = await sentBody();
    const format = body.response_format as { json_schema: { schema: unknown } };

    expect(keywordsOf(format.json_schema.schema)).toEqual([
      "additionalProperties",
      "enum",
      "items",
      "properties",
      "required",
      "type",
    ]);
  });
});

describe("chatCompletionsProvider, the answer", () => {
  it("returns the content of the first choice and the token usage", async () => {
    expect(await acme(answering(200, chatCompletion(TEXT))).complete(request)).toEqual({
      text: TEXT,
      inputTokens: 2095,
      outputTokens: 503,
    });
  });

  it("accepts an answer with no refusal field: not every vendor has one", async () => {
    const body = chatCompletion(TEXT, { message: { role: "assistant", content: TEXT } });

    expect(await acme(answering(200, body)).complete(request)).toMatchObject({ text: TEXT });
  });
});

describe("chatCompletionsProvider, failures", () => {
  it.each([
    ["no usage", { ...chatCompletion(TEXT), usage: undefined }],
    ["a negative token count", { ...chatCompletion(TEXT), usage: { prompt_tokens: -1 } }],
    ["no choices", { ...chatCompletion(TEXT), choices: undefined }],
    ["another API's shape", { content: [{ type: "text", text: "{}" }], stop_reason: "end_turn" }],
  ])("fails as malformed on a 2xx body with %s", async (_case, body) => {
    await expect(acme(answering(200, body)).complete(request)).rejects.toMatchObject({
      name: "ProviderError",
      kind: "malformed",
      usage: undefined,
    });
  });

  it.each([
    [
      "an answer cut at the output limit",
      chatCompletion(TEXT, { finish_reason: "length" }),
      "length",
    ],
    [
      "a refusal, even with a content beside it",
      chatCompletion(TEXT, { message: { content: TEXT, refusal: "I cannot assess this." } }),
      "refusal",
    ],
    ["a null content", chatCompletion(null), "stop"],
    ["an empty list of choices", { ...chatCompletion(TEXT), choices: [] }, "undefined"],
  ])(
    "fails with no answer on %s, and reports the tokens it was billed",
    async (_case, body, why) => {
      await expect(acme(answering(200, body)).complete(request)).rejects.toMatchObject({
        name: "ProviderError",
        kind: "no-answer",
        message: expect.stringContaining(`stop reason: ${why}`),
        usage: { inputTokens: 2095, outputTokens: 503 },
      });
    },
  );

  itFailsLikeEveryAdapter(acme);
  itNeverShowsTheKey(acme, API_KEY);
});
