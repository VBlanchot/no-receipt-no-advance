import { describe, expect, it } from "vitest";

import { googleProvider } from "@/agents/providers/google";
import { RiskAssessment } from "@/domain/entities";

import { assessmentJson } from "../../../fixtures/batipro";
import {
  answering,
  itFailsLikeEveryAdapter,
  itNeverShowsTheKey,
  keywordsOf,
  request,
  sentBy,
} from "../../../fixtures/provider-call";

const API_KEY = "AIza-test-0123456789";
const USAGE = {
  promptTokenCount: 2095,
  candidatesTokenCount: 400,
  thoughtsTokenCount: 103,
  totalTokenCount: 2598,
};

function candidate(text: string, finishReason = "STOP") {
  return { content: { role: "model", parts: [{ text }] }, finishReason, index: 0 };
}

/** A generateContent answer with the documented fields (EXTERNAL-APIS.md, section 4.2). */
function generated(patch: Record<string, unknown> = {}) {
  return {
    candidates: [candidate(JSON.stringify(assessmentJson))],
    usageMetadata: USAGE,
    ...patch,
  };
}

function flash(fetchFn: typeof fetch) {
  return googleProvider({ apiKey: API_KEY, model: "gemini-3.8-flash", fetch: fetchFn });
}

describe("googleProvider, the request", () => {
  const sentBody = () => sentBy(flash, generated());

  it("names the provider and the model it is bound to", () => {
    expect(flash(answering(200, generated()))).toMatchObject({
      provider: "google",
      model: "gemini-3.8-flash",
    });
  });

  it("posts to generateContent for its model, with the key in a header", async () => {
    const { url, init } = await sentBody();

    expect(url).toBe(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent",
    );
    expect(String(url)).not.toContain(API_KEY);
    expect(init).toMatchObject({
      method: "POST",
      headers: { "x-goog-api-key": API_KEY, "content-type": "application/json" },
    });
  });

  it("sends the system prompt as the system instruction and the user prompt as one user turn", async () => {
    const { body } = await sentBody();

    expect(body).toMatchObject({
      systemInstruction: { parts: [{ text: request.system }] },
      contents: [{ role: "user", parts: [{ text: request.user }] }],
    });
  });

  it("asks for JSON constrained by the schema, with a low thinking level", async () => {
    const { body } = await sentBody();

    expect(body.generationConfig).toMatchObject({
      responseMimeType: "application/json",
      responseJsonSchema: {
        type: "object",
        required: Object.keys(RiskAssessment.shape),
        properties: {
          decision: { type: "string", enum: ["grant", "refuse"] },
          findings: { type: "array", items: { type: "object" } },
        },
      },
      thinkingConfig: { thinkingLevel: "low" },
    });
  });

  it("sends only the schema keywords the structured-output guide shows", async () => {
    const { body } = await sentBody();
    const { responseJsonSchema } = body.generationConfig as { responseJsonSchema: unknown };

    expect(keywordsOf(responseJsonSchema)).toEqual([
      "enum",
      "items",
      "properties",
      "required",
      "type",
    ]);
  });

  it.each(["temperature", "topP", "topK", "candidateCount"])(
    "never sends %s: Gemini 3.8 ignores it and later generations refuse it",
    async (field) => {
      const { body } = await sentBody();

      expect(body).not.toHaveProperty(field);
      expect(body.generationConfig).not.toHaveProperty(field);
    },
  );
});

describe("googleProvider, the answer", () => {
  it("returns the JSON text, and bills the thinking tokens as output", async () => {
    expect(await flash(answering(200, generated())).complete(request)).toEqual({
      text: JSON.stringify(assessmentJson),
      inputTokens: 2095,
      outputTokens: 503,
    });
  });

  it("joins the text parts of the first candidate", async () => {
    const parts = [{ text: '{"decision":' }, { inlineData: {} }, { text: '"refuse"}' }];
    const body = generated({ candidates: [{ content: { parts }, finishReason: "STOP" }] });

    const completion = await flash(answering(200, body)).complete(request);

    expect(completion.text).toBe('{"decision":"refuse"}');
  });

  it("reads an absent output counter as zero", async () => {
    const body = generated({ usageMetadata: { promptTokenCount: 2095 } });

    const completion = await flash(answering(200, body)).complete(request);

    expect(completion).toMatchObject({ inputTokens: 2095, outputTokens: 0 });
  });
});

describe("googleProvider, failures", () => {
  it.each([
    [400, "INVALID_ARGUMENT"],
    [403, "PERMISSION_DENIED"],
    [429, "RESOURCE_EXHAUSTED"],
    [503, "UNAVAILABLE"],
  ])("fails as an HTTP error on %d %s", async (status, state) => {
    const body = { error: { code: status, message: "Refused.", status: state } };

    await expect(flash(answering(status, body)).complete(request)).rejects.toMatchObject({
      name: "ProviderError",
      kind: "http",
      message: expect.stringMatching(new RegExp(`^HTTP ${status}: .*${state}`)),
    });
  });

  it.each([
    ["no usage", generated({ usageMetadata: undefined })],
    ["no prompt counter", generated({ usageMetadata: { candidatesTokenCount: 3 } })],
    ["a negative token count", generated({ usageMetadata: { promptTokenCount: -1 } })],
    [
      "a fractional token count",
      generated({ usageMetadata: { ...USAGE, thoughtsTokenCount: 0.5 } }),
    ],
    ["another API's shape", { choices: [{ message: { content: "{}" } }] }],
  ])("fails as malformed on a 2xx body with %s", async (_case, body) => {
    await expect(flash(answering(200, body)).complete(request)).rejects.toMatchObject({
      name: "ProviderError",
      kind: "malformed",
      usage: undefined,
    });
  });

  it.each([
    ["an answer cut at the output limit", [candidate('{"decision":', "MAX_TOKENS")], "MAX_TOKENS"],
    ["an answer stopped by the safety filter", [{ finishReason: "SAFETY" }], "SAFETY"],
    ["a candidate with no content", [{ finishReason: "STOP" }], "STOP"],
    ["a blocked prompt, which has no candidate", undefined, "undefined"],
  ])(
    "fails with no answer on %s, and reports the tokens it was billed",
    async (_case, candidates, why) => {
      const body = generated({ candidates });

      await expect(flash(answering(200, body)).complete(request)).rejects.toMatchObject({
        name: "ProviderError",
        kind: "no-answer",
        message: expect.stringContaining(why),
        usage: { inputTokens: 2095, outputTokens: 503 },
      });
    },
  );

  itFailsLikeEveryAdapter(flash);
  itNeverShowsTheKey(flash, API_KEY);
});
