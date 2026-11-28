import { describe, expect, it } from "vitest";

import { askApi } from "@/app/api-client";

const TOKEN = "test-token-for-unit-tests-only";
const REQUEST = { path: "/api/cases", body: { demoCase: "nominal" } };
const ANSWER = { id: "case-0101010101010101", status: "APPROVED" };

/** A server that records what it was sent and answers what the test says. */
function serverAnswering(answer: () => Response) {
  const sent: { url: string; init: RequestInit | undefined }[] = [];
  const fetchImpl: typeof fetch = async (url, init) => {
    sent.push({ url: String(url), init });
    return answer();
  };
  return { api: { fetchImpl, token: TOKEN }, sent };
}

const json = (status: number, body: unknown) => () =>
  new Response(JSON.stringify(body), { status });

describe("askApi", () => {
  it("posts the body as JSON with the bearer token, and gives the answer back", async () => {
    const { api, sent } = serverAnswering(json(200, ANSWER));

    const answer = await askApi(api, REQUEST);

    expect(answer).toEqual({ ok: true, answer: ANSWER });
    expect(sent).toHaveLength(1);
    expect(sent[0]?.url).toBe("/api/cases");
    expect(sent[0]?.init).toMatchObject({
      method: "POST",
      headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" },
      body: '{"demoCase":"nominal"}',
    });
  });

  it("gives the reason of a refusal as the API words it", async () => {
    const refusal = {
      code: "INVALID_TRANSITION",
      message: "Cannot expire case case-01: it is ADVANCED, not APPROVED.",
      correlationId: "5f0c1a2e",
    };
    const { api } = serverAnswering(json(409, { error: refusal }));

    expect(await askApi(api, REQUEST)).toEqual({
      ok: false,
      message: "Cannot expire case case-01: it is ADVANCED, not APPROVED.",
    });
  });

  it("says so when a failure is not in the error format of the API", async () => {
    const { api } = serverAnswering(
      () => new Response("<html>Bad gateway</html>", { status: 502 }),
    );

    expect(await askApi(api, REQUEST)).toEqual({
      ok: false,
      message: "The server gave an unreadable answer (HTTP 502).",
    });
  });

  it("says so when the server cannot be reached", async () => {
    const api = {
      token: TOKEN,
      fetchImpl: () => Promise.reject(new TypeError("Failed to fetch")),
    };

    expect(await askApi(api, REQUEST)).toEqual({
      ok: false,
      message: "The server did not answer.",
    });
  });
});
