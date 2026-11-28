import { describe, expect, it, vi } from "vitest";

import { postJson } from "@/agents/providers/http";

const SECRET = "sk-test-0123456789";
const post = {
  url: "https://api.example.test/v1/answer",
  headers: { authorization: `Bearer ${SECRET}` },
  body: { question: "ça va ?" },
  secret: SECRET,
};

function answering(status: number, body: string) {
  return vi.fn<typeof fetch>(() => Promise.resolve(new Response(body, { status })));
}

function failing(error: unknown) {
  return vi.fn<typeof fetch>(() => Promise.reject(error));
}

describe("postJson", () => {
  it("posts the body as JSON, with a time limit, and returns the parsed answer", async () => {
    const fetchFn = answering(200, '{"answer":42}');

    expect(await postJson(fetchFn, post)).toEqual({ answer: 42 });

    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFn.mock.calls[0] ?? [];
    expect(url).toBe(post.url);
    expect(init).toMatchObject({ method: "POST" });
    expect(init?.body).toBe('{"question":"ça va ?"}');
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it("sends the caller's headers and declares the body as JSON itself", async () => {
    const fetchFn = answering(200, "{}");

    await postJson(fetchFn, post);

    expect(fetchFn.mock.calls[0]?.[1]?.headers).toEqual({
      authorization: `Bearer ${SECRET}`,
      "content-type": "application/json",
    });
  });

  it.each([400, 401, 429, 500, 529])("fails with the status on HTTP %d", async (status) => {
    const fetchFn = answering(status, '{"error":{"type":"overloaded_error"}}');

    await expect(postJson(fetchFn, post)).rejects.toMatchObject({
      name: "ProviderError",
      kind: "http",
      message: `HTTP ${status}: {"error":{"type":"overloaded_error"}}`,
      usage: undefined,
    });
  });

  it("keeps only the start of a long error body", async () => {
    const failure = await postJson(answering(500, "x".repeat(5_000)), post).catch(
      (error: unknown) => error,
    );

    expect(failure).toHaveProperty("message", `HTTP 500: ${"x".repeat(300)}`);
  });

  it("fails as malformed when a 2xx body is not JSON", async () => {
    await expect(postJson(answering(200, "<html>gateway</html>"), post)).rejects.toMatchObject({
      kind: "malformed",
      message: "The response body is not JSON.",
    });
  });

  it.each([
    ["an unreachable host", new TypeError("fetch failed")],
    ["a timeout", new DOMException("The operation timed out.", "TimeoutError")],
    ["a thrown value that is not an Error", "socket hang up"],
  ])("fails as a network error on %s", async (_case, thrown) => {
    await expect(postJson(failing(thrown), post)).rejects.toMatchObject({
      kind: "network",
      message: expect.stringContaining(String(thrown)),
    });
  });

  it("fails as a network error when the body cannot be read to the end", async () => {
    const broken = new Response(
      new ReadableStream({ start: (controller) => controller.error(new Error("reset")) }),
    );

    await expect(
      postJson(
        vi.fn<typeof fetch>(() => Promise.resolve(broken)),
        post,
      ),
    ).rejects.toMatchObject({ kind: "network" });
  });
});

describe("postJson, the secret", () => {
  it("reports a failure as it is when the server takes no key: there is nothing to hide", async () => {
    const keyless = { ...post, headers: {}, secret: undefined };

    await expect(postJson(answering(404, "model not found"), keyless)).rejects.toThrow(
      "HTTP 404: model not found",
    );
    await expect(postJson(failing(new Error("refused")), keyless)).rejects.toThrow(
      "The request failed before any answer: Error: refused",
    );
  });

  it.each([
    ["a network error that quotes it", failing(new Error(`bad header x-api-key: ${SECRET}`))],
    ["an error body that echoes it", answering(401, `{"message":"Invalid key ${SECRET}"}`)],
  ])("never lets the secret into %s", async (_case, fetchFn) => {
    const failure: unknown = await postJson(fetchFn, post).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(Error);
    expect(failure).toHaveProperty("message", expect.stringContaining("[redacted]"));
    const { message, stack } = failure as Error;
    expect(`${message} ${stack} ${JSON.stringify(failure)}`).not.toContain(SECRET);
    expect(failure).not.toHaveProperty("cause");
  });
});
