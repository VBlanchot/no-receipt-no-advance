import { describe, expect, it } from "vitest";
import { z } from "zod";

import { jsonApiProvider } from "@/agents/providers/json-api";

import {
  answering,
  itFailsLikeEveryAdapter,
  itNeverShowsTheKey,
  request,
  sentBy,
} from "../../../fixtures/provider-call";

const API_KEY = "sk-echo-test-0123456789";
const URL = "https://api.echo.test/v1/answer";

/** The smallest API one can describe: enough to see what the shared part does on its own. */
function echo(fetchFn: typeof fetch) {
  return jsonApiProvider(
    {
      provider: "echo",
      finished: "done",
      response: z.object({
        said: z.string().nullish(),
        why: z.string().nullable(),
        tokens: z.tuple([z.int(), z.int()]),
      }),
      body: (model, { user }) => ({ model, prompt: user }),
      answer: ({ said, why, tokens: [inputTokens, outputTokens] }) => ({
        text: said,
        stopReason: why,
        tokens: { inputTokens, outputTokens },
      }),
    },
    { apiKey: API_KEY, model: "echo-1", fetch: fetchFn, url: URL, headers: { "x-key": API_KEY } },
  );
}

const answer = { said: '{"decision":"grant"}', why: "done", tokens: [120, 30] };

describe("jsonApiProvider", () => {
  it("names the provider and the model it is bound to", () => {
    expect(echo(answering(200, answer))).toMatchObject({ provider: "echo", model: "echo-1" });
  });

  it("posts the body the API builds from the model and the request", async () => {
    const { url, init, body } = await sentBy(echo, answer);

    expect(url).toBe(URL);
    expect(init).toMatchObject({ method: "POST", headers: { "x-key": API_KEY } });
    expect(body).toEqual({ model: "echo-1", prompt: request.user });
  });

  it("returns the text and the tokens the API reads in the response", async () => {
    expect(await echo(answering(200, answer)).complete(request)).toEqual({
      text: '{"decision":"grant"}',
      inputTokens: 120,
      outputTokens: 30,
    });
  });
});

describe("jsonApiProvider, failures", () => {
  it("fails as malformed, naming the provider, when the response has another shape", async () => {
    const other = { choices: [{ message: { content: "{}" } }] };

    await expect(echo(answering(200, other)).complete(request)).rejects.toMatchObject({
      name: "ProviderError",
      kind: "malformed",
      message: expect.stringContaining("echo"),
      usage: undefined,
    });
  });

  it.each([
    ["stopped for another reason", { ...answer, why: "refusal" }, "refusal"],
    ["stopped for no stated reason", { ...answer, why: null }, "null"],
    ["finished without a text", { ...answer, said: undefined }, "done"],
    ["finished with a null text", { ...answer, said: null }, "done"],
  ])("fails with no answer when the model %s, and reports the tokens", async (_case, body, why) => {
    await expect(echo(answering(200, body)).complete(request)).rejects.toMatchObject({
      name: "ProviderError",
      kind: "no-answer",
      message: `The model gave no complete answer (stop reason: ${why}).`,
      usage: { inputTokens: 120, outputTokens: 30 },
    });
  });

  it("fails as an HTTP error on a refused request", async () => {
    await expect(echo(answering(429, { error: "slow down" })).complete(request)).rejects.toThrow(
      'HTTP 429: {"error":"slow down"}',
    );
  });

  itFailsLikeEveryAdapter(echo);
  itNeverShowsTheKey(echo, API_KEY);
});
