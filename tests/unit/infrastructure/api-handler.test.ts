import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { Sompi } from "@/domain/entities";
import { apiHandler } from "@/infrastructure/api-handler";
import { DomainError } from "@/infrastructure/errors";
import { currentCorrelationId } from "@/infrastructure/request-context";

const API_TOKEN = "test-token-for-unit-tests-only";
const BEARER = { authorization: `Bearer ${API_TOKEN}` };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const NO_PARAMS = { params: Promise.resolve({}) };

const CaseParams = z.object({ id: z.string().min(1) });
const Deposit = z.object({ number: z.string().min(1), amount: Sompi });

interface ErrorBody {
  error: { code: string; message: string; correlationId: string };
}

function post(body: unknown, headers: Record<string, string> = BEARER): Request {
  return new Request("http://localhost/api/cases", {
    method: "POST",
    headers,
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

function get(headers: Record<string, string> = BEARER): Request {
  return new Request("http://localhost/api/cases/case-1", { headers });
}

async function errorOf(response: Response): Promise<ErrorBody["error"]> {
  const body = (await response.json()) as ErrorBody;
  return body.error;
}

/** Stdout is where the logger writes: captured to read the logs, and to keep the test run quiet. */
function captureStdout() {
  const write = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
  return () => write.mock.calls.map(([line]) => String(line)).join("");
}

let logs: () => string;

beforeEach(() => {
  vi.stubEnv("API_TOKEN", API_TOKEN);
  logs = captureStdout();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("apiHandler: authentication", () => {
  const handle = vi.fn(() => ({ ok: true }));
  const route = apiHandler({}, handle);

  beforeEach(() => handle.mockClear());

  it.each([
    ["no authorization header", {}],
    ["a wrong token", { authorization: "Bearer wrong-token-for-unit-tests-xxxx" }],
    ["a token that only starts like the right one", { authorization: "Bearer test-token" }],
    ["the right token followed by more", { authorization: `Bearer ${API_TOKEN}x` }],
    ["the right token under another scheme", { authorization: `Basic ${API_TOKEN}` }],
    ["the right token without a scheme", { authorization: API_TOKEN }],
    ["an empty bearer", { authorization: "Bearer " }],
  ])("refuses %s with 401 and never runs the route", async (_case, headers) => {
    const response = await route(get(headers), NO_PARAMS);

    expect(response.status).toBe(401);
    expect(await errorOf(response)).toMatchObject({
      code: "UNAUTHENTICATED",
      message: "A valid bearer token is required.",
    });
    expect(handle).not.toHaveBeenCalled();
  });

  it.each([
    ["with a bearer token", { authorization: `Bearer ${API_TOKEN}` }],
    ["with an empty bearer", { authorization: "Bearer " }],
    ["without a header", {}],
  ])("refuses every request %s when API_TOKEN is not set", async (_case, headers) => {
    vi.stubEnv("API_TOKEN", "");

    const response = await route(get(headers), NO_PARAMS);

    expect(response.status).toBe(401);
    expect((await errorOf(response)).code).toBe("UNAUTHENTICATED");
    expect(handle).not.toHaveBeenCalled();
    expect(logs()).toContain("API_TOKEN is not set");
  });

  it("authenticates before it validates, so an anonymous caller learns nothing of the schema", async () => {
    const guarded = apiHandler({ body: Deposit }, handle);

    const response = await guarded(post({ amount: -1 }, {}), NO_PARAMS);

    expect(response.status).toBe(401);
  });

  it("runs the route with the right token", async () => {
    const response = await route(get(), NO_PARAMS);

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/json");
    expect(await response.json()).toEqual({ ok: true });
  });
});

describe("apiHandler: validation", () => {
  const route = apiHandler({ body: Deposit, params: CaseParams }, ({ body, params }) => ({
    id: params.id,
    number: body.number,
    isBigint: typeof body.amount === "bigint",
  }));
  const params = { params: Promise.resolve({ id: "case-1" }) };

  it("gives the route the parsed body and the awaited params", async () => {
    const response = await route(post({ number: "F-2026-001", amount: "900000000" }), params);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ id: "case-1", number: "F-2026-001", isBigint: true });
  });

  it("refuses an invalid body with 400, naming the fields without echoing their values", async () => {
    const response = await route(post({ number: "", amount: "12,5 Jean Dupont" }), params);
    const text = await response.clone().text();

    expect(response.status).toBe(400);
    expect(await errorOf(response)).toEqual({
      code: "VALIDATION",
      message: "Invalid body: number, amount.",
      correlationId: expect.stringMatching(UUID),
    });
    expect(text).not.toContain("Jean Dupont");
  });

  it("names a nested field by its path and a wrong root by (root)", async () => {
    const nested = apiHandler({ body: z.object({ invoice: Deposit }) }, () => ({}));

    const deep = await nested(post({ invoice: { number: "F-1", amount: 0 } }), NO_PARAMS);
    const root = await nested(post([]), NO_PARAMS);

    expect((await errorOf(deep)).message).toBe("Invalid body: invoice.amount.");
    expect((await errorOf(root)).message).toBe("Invalid body: (root).");
  });

  it("refuses a body that is not JSON with 400", async () => {
    const response = await route(post("{ number: "), params);

    expect(response.status).toBe(400);
    expect(await errorOf(response)).toMatchObject({
      code: "VALIDATION",
      message: "The request body is not valid JSON.",
    });
  });

  it("refuses invalid route params with 400", async () => {
    const response = await route(post({ number: "F-1", amount: "1" }), {
      params: Promise.resolve({ id: "" }),
    });

    expect(response.status).toBe(400);
    expect((await errorOf(response)).message).toBe("Invalid params: id.");
  });
});

describe("apiHandler: failures", () => {
  it.each([
    ["CASE_NOT_FOUND", 404],
    ["INVALID_TRANSITION", 409],
    ["GOVERNANCE_REFUSED", 422],
  ] as const)("renders the domain error %s with the status %i", async (code, status) => {
    const route = apiHandler({}, () => {
      throw new DomainError(code, "Shown to the caller.");
    });

    const response = await route(get(), NO_PARAMS);

    expect(response.status).toBe(status);
    expect(await errorOf(response)).toMatchObject({ code, message: "Shown to the caller." });
  });

  it("renders an error of another lane by its registered code", async () => {
    const route = apiHandler({}, () =>
      Promise.reject(
        Object.assign(new Error("Invoice already financed."), { code: "DOUBLE_FINANCING" }),
      ),
    );

    const response = await route(get(), NO_PARAMS);

    expect(response.status).toBe(409);
    expect(await errorOf(response)).toMatchObject({
      code: "DOUBLE_FINANCING",
      message: "Invoice already financed.",
    });
  });

  it("hides an unknown error behind a generic 500 and keeps the detail for the logs", async () => {
    const route = apiHandler({}, () => {
      throw new Error("connect ECONNREFUSED 10.0.0.4:16210");
    });

    const response = await route(get(), NO_PARAMS);
    const text = await response.clone().text();
    const error = await errorOf(response);

    expect(response.status).toBe(500);
    expect(error).toMatchObject({ code: "INTERNAL", message: "Internal error." });
    expect(text).not.toContain("ECONNREFUSED");
    expect(logs()).toContain("connect ECONNREFUSED 10.0.0.4:16210");
    expect(logs()).toContain(error.correlationId);
  });

  it("answers 500 in the same format when the environment itself is refused", async () => {
    vi.stubEnv("KASPA_NETWORK", "mainnet");

    const response = await apiHandler({}, () => ({}))(get(), NO_PARAMS);

    expect(response.status).toBe(500);
    expect((await errorOf(response)).code).toBe("INTERNAL");
  });
});

describe("apiHandler: response", () => {
  it("writes a bigint as a decimal string, at any depth", async () => {
    const route = apiHandler({}, () => ({
      amount: 12_345_678_901_234_567_890n,
      split: [{ financierSompi: 900n }, { supplierSompi: 100n }],
    }));

    const response = await route(get(), NO_PARAMS);

    expect(await response.text()).toBe(
      '{"amount":"12345678901234567890","split":[{"financierSompi":"900"},{"supplierSompi":"100"}]}',
    );
  });

  it("echoes the correlation id of an error in the body and in a header", async () => {
    const response = await apiHandler({}, () => ({}))(get({}), NO_PARAMS);
    const header = response.headers.get("x-correlation-id");

    expect(header).toMatch(UUID);
    expect((await errorOf(response)).correlationId).toBe(header);
  });

  it("runs the route inside the request context named by the response header", async () => {
    const route = apiHandler({}, async () => {
      await Promise.resolve();
      return { seen: currentCorrelationId() };
    });

    const response = await route(get(), NO_PARAMS);

    expect(await response.json()).toEqual({ seen: response.headers.get("x-correlation-id") });
  });

  it("gives each request its own correlation id", async () => {
    const route = apiHandler({}, () => ({}));

    const [first, second] = await Promise.all([route(get(), NO_PARAMS), route(get(), NO_PARAMS)]);

    expect(first.headers.get("x-correlation-id")).not.toBe(second.headers.get("x-correlation-id"));
  });
});
