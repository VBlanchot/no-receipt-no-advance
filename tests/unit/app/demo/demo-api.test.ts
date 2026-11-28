import { describe, expect, it } from "vitest";

import { askCase, type CaseJson, stepRequest, submitRequest } from "@/app/demo/demo-api";

const TOKEN = "test-token-for-unit-tests-only";
/** Only what the requests read of a case. */
const VIEW = { id: "case-0101010101010101", invoice: { amount: "1000000000" } } as CaseJson;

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

describe("submitRequest", () => {
  it("opens a case from the key of a demo invoice", () => {
    expect(submitRequest("trapped")).toEqual({
      path: "/api/cases",
      body: { demoCase: "trapped" },
    });
  });
});

describe("stepRequest", () => {
  it.each(["advance", "expire"] as const)("asks to %s the case, with nothing to add", (step) => {
    expect(stepRequest(step, VIEW)).toEqual({
      path: `/api/cases/case-0101010101010101/${step}`,
      body: {},
    });
  });

  it.each(["approve", "reject"] as const)("signs a human decision to %s", (step) => {
    const { path, body } = stepRequest(step, VIEW);

    expect(path).toBe(`/api/cases/case-0101010101010101/${step}`);
    expect(body).toEqual({ approver: "demo-operator" });
  });

  it("repays the invoice amount, as the decimal string the case gave", () => {
    expect(stepRequest("repay", VIEW).body).toEqual({ paidSompi: "1000000000" });
  });
});

describe("askCase", () => {
  it("posts the body as JSON with the bearer token, and gives the case back", async () => {
    const { api, sent } = serverAnswering(json(200, VIEW));

    const answer = await askCase(api, submitRequest("nominal"));

    expect(answer).toEqual({ ok: true, view: VIEW });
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

    expect(await askCase(api, stepRequest("expire", VIEW))).toEqual({
      ok: false,
      message: "Cannot expire case case-01: it is ADVANCED, not APPROVED.",
    });
  });

  it("says so when a failure is not in the error format of the API", async () => {
    const { api } = serverAnswering(
      () => new Response("<html>Bad gateway</html>", { status: 502 }),
    );

    expect(await askCase(api, stepRequest("advance", VIEW))).toEqual({
      ok: false,
      message: "The server gave an unreadable answer (HTTP 502).",
    });
  });

  it("says so when the server cannot be reached", async () => {
    const api = {
      token: TOKEN,
      fetchImpl: () => Promise.reject(new TypeError("Failed to fetch")),
    };

    expect(await askCase(api, stepRequest("advance", VIEW))).toEqual({
      ok: false,
      message: "The server did not answer.",
    });
  });
});
