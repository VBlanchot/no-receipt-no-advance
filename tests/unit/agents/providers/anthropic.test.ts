import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { anthropicProvider } from "@/agents/providers/anthropic";
import { RiskAssessment } from "@/domain/entities";

import { assessmentJson } from "../../../fixtures/batipro";

const API_KEY = "sk-ant-test-0123456789";
const request = {
  system: "You assess invoices.",
  user: "Invoice FA-2026-0042, 10 000 KAS.",
  schema: z.toJSONSchema(RiskAssessment),
};

/** The documented Messages API answer (EXTERNAL-APIS.md, section 4.1), carrying our JSON. */
function message(patch: Record<string, unknown> = {}) {
  return {
    id: "msg_013Zva2CMHLNnXjNJJKqJ2EF",
    type: "message",
    role: "assistant",
    model: "claude-haiku-5-5",
    content: [{ type: "text", text: JSON.stringify(assessmentJson) }],
    stop_reason: "end_turn",
    stop_sequence: null,
    usage: {
      input_tokens: 2095,
      output_tokens: 503,
      cache_creation_input_tokens: 0,
      cache_read_input_tokens: 0,
      output_tokens_details: { thinking_tokens: 0 },
      service_tier: "standard",
    },
    ...patch,
  };
}

function answering(status: number, body: unknown) {
  return vi.fn<typeof fetch>(() => Promise.resolve(new Response(JSON.stringify(body), { status })));
}

function haiku(fetchFn: typeof fetch) {
  return anthropicProvider({ apiKey: API_KEY, model: "claude-haiku-5-5", fetch: fetchFn });
}

/** Every keyword used anywhere in a JSON Schema, property names excluded. */
function keywordsOf(schema: unknown): string[] {
  if (typeof schema !== "object" || schema === null) {
    return [];
  }
  const { properties = {}, items, ...rest } = schema as Record<string, unknown>;
  return [
    ...Object.keys(rest),
    ...("properties" in schema ? ["properties"] : []),
    ...Object.values(properties as object).flatMap(keywordsOf),
    ...(items === undefined ? [] : ["items", ...keywordsOf(items)]),
  ];
}

describe("anthropicProvider, the request", () => {
  async function sentBody() {
    const fetchFn = answering(200, message());
    await haiku(fetchFn).complete(request);
    const [url, init] = fetchFn.mock.calls[0] ?? [];
    return { url, init, body: JSON.parse(String(init?.body)) as Record<string, unknown> };
  }

  it("names the provider and the model it is bound to", () => {
    expect(haiku(answering(200, message()))).toMatchObject({
      provider: "anthropic",
      model: "claude-haiku-5-5",
    });
  });

  it("posts to the Messages API with the key and the pinned API version", async () => {
    const { url, init } = await sentBody();

    expect(url).toBe("https://api.anthropic.com/v1/messages");
    expect(init).toMatchObject({
      method: "POST",
      headers: {
        "x-api-key": API_KEY,
        "anthropic-version": "2026-10-21",
        "content-type": "application/json",
      },
    });
  });

  it("sends the model, the system prompt and the user prompt as one user message", async () => {
    const { body } = await sentBody();

    expect(body).toMatchObject({
      model: "claude-haiku-5-5",
      system: request.system,
      messages: [{ role: "user", content: request.user }],
    });
    expect(body.max_tokens).toBeGreaterThanOrEqual(4096);
  });

  it("asks for JSON constrained by the schema, every object closed", async () => {
    const { body } = await sentBody();

    expect(body.output_config).toMatchObject({
      format: {
        type: "json_schema",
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

  it("sends only the schema keywords the API documents as supported", async () => {
    const { body } = await sentBody();
    const { format } = body.output_config as { format: { schema: unknown } };

    expect(keywordsOf(request.schema)).toEqual(
      expect.arrayContaining(["minimum", "maximum", "minLength", "pattern", "$schema"]),
    );
    expect([...new Set(keywordsOf(format.schema))].sort()).toEqual([
      "additionalProperties",
      "enum",
      "format",
      "items",
      "properties",
      "required",
      "type",
    ]);
  });

  it.each(["temperature", "top_p", "top_k"])(
    "never sends %s: Haiku 5.5 answers 400 to it",
    async (field) => {
      const { body } = await sentBody();

      expect(body).not.toHaveProperty(field);
    },
  );
});

describe("anthropicProvider, the answer", () => {
  it("returns the JSON text and the token usage", async () => {
    expect(await haiku(answering(200, message())).complete(request)).toEqual({
      text: JSON.stringify(assessmentJson),
      inputTokens: 2095,
      outputTokens: 503,
    });
  });

  it("reads the text block by its type: thinking blocks come first", async () => {
    const content = [
      { type: "thinking", thinking: "", signature: "EqQBCgIYAhIM" },
      { type: "text", text: '{"decision":"refuse"}' },
    ];

    const completion = await haiku(answering(200, message({ content }))).complete(request);

    expect(completion.text).toBe('{"decision":"refuse"}');
  });

  it("counts cache writes and cache reads in the prompt tokens: they decide the price tier", async () => {
    const usage = {
      input_tokens: 60_000,
      output_tokens: 500,
      cache_creation_input_tokens: 30_000,
      cache_read_input_tokens: 10_001,
    };

    const completion = await haiku(answering(200, message({ usage }))).complete(request);

    expect(completion).toMatchObject({ inputTokens: 100_001, outputTokens: 500 });
  });

  it.each([null, undefined])("reads a cache counter of %s as zero", async (absent) => {
    const usage = {
      input_tokens: 2095,
      output_tokens: 503,
      cache_creation_input_tokens: absent,
      cache_read_input_tokens: absent,
    };

    const completion = await haiku(answering(200, message({ usage }))).complete(request);

    expect(completion).toMatchObject({ inputTokens: 2095, outputTokens: 503 });
  });
});

describe("anthropicProvider, failures", () => {
  it.each([
    [400, "invalid_request_error"],
    [401, "authentication_error"],
    [429, "rate_limit_error"],
    [500, "api_error"],
    [529, "overloaded_error"],
  ])("fails as an HTTP error on %d %s", async (status, type) => {
    const body = { type: "error", error: { type, message: "Refused." }, request_id: "req_01" };

    await expect(haiku(answering(status, body)).complete(request)).rejects.toMatchObject({
      name: "ProviderError",
      kind: "http",
      message: expect.stringMatching(new RegExp(`^HTTP ${status}: .*${type}`)),
    });
  });

  it("fails as malformed when the body is not JSON", async () => {
    const fetchFn = vi.fn<typeof fetch>(() => Promise.resolve(new Response("<html>502</html>")));

    await expect(haiku(fetchFn).complete(request)).rejects.toMatchObject({ kind: "malformed" });
  });

  it.each([
    ["no usage", message({ usage: undefined })],
    ["a negative token count", message({ usage: { input_tokens: -1, output_tokens: 3 } })],
    ["a fractional token count", message({ usage: { input_tokens: 1.5, output_tokens: 3 } })],
    ["no content", message({ content: undefined })],
    ["another API's shape", { choices: [{ message: { content: "{}" } }] }],
    ["a JSON null", null],
  ])("fails as malformed on a 2xx body with %s", async (_case, body) => {
    await expect(haiku(answering(200, body)).complete(request)).rejects.toMatchObject({
      name: "ProviderError",
      kind: "malformed",
      usage: undefined,
    });
  });

  it.each([
    ["a refusal", message({ stop_reason: "refusal" })],
    ["an answer cut at max_tokens", message({ stop_reason: "max_tokens" })],
    ["an answer with no text block", message({ content: [{ type: "thinking", thinking: "" }] })],
  ])("fails with no answer on %s, and reports the tokens it was billed", async (_case, body) => {
    await expect(haiku(answering(200, body)).complete(request)).rejects.toMatchObject({
      name: "ProviderError",
      kind: "no-answer",
      message: expect.stringContaining(String(body.stop_reason)),
      usage: { inputTokens: 2095, outputTokens: 503 },
    });
  });

  it("fails as a network error when the API cannot be reached", async () => {
    const fetchFn = vi.fn<typeof fetch>(() => Promise.reject(new TypeError("fetch failed")));

    await expect(haiku(fetchFn).complete(request)).rejects.toMatchObject({ kind: "network" });
  });

  it.each([
    ["a network error", () => Promise.reject(new Error(`connect failed, x-api-key=${API_KEY}`))],
    ["an error body", () => Promise.resolve(new Response(`key ${API_KEY}`, { status: 401 }))],
  ])("never shows the API key in %s", async (_case, respond) => {
    const failure: unknown = await haiku(vi.fn<typeof fetch>(respond))
      .complete(request)
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(Error);
    expect(`${String(failure)} ${String((failure as Error).stack)}`).not.toContain(API_KEY);
  });
});
