import { describe, expect, it } from "vitest";

import { createLogger } from "@/infrastructure/logger";
import { runWithCorrelationId } from "@/infrastructure/request-context";

/** A value that must never be written, whatever the property that holds it. */
const SECRET = "s3cr3t-value";
const REDACTED = "[REDACTED]";

/** Stands for stdout: what a log collector would receive, line by line. */
function captureLogs(category = "test") {
  const lines: string[] = [];
  const log = createLogger(category, { write: (line) => lines.push(line) });
  return {
    log,
    text: () => lines.join(""),
    entries: () => lines.map((line): unknown => JSON.parse(line)),
  };
}

describe("createLogger", () => {
  it("writes one JSON line per entry, tagged with its category", () => {
    const { log, entries } = captureLogs("api");

    log.info({ caseId: "case-1" }, "Case created");

    expect(entries()).toEqual([
      expect.objectContaining({ category: "api", caseId: "case-1", msg: "Case created" }),
    ]);
  });

  it("does not name the machine or the process", () => {
    const { log, entries } = captureLogs();

    log.info("started");

    expect(entries()[0]).not.toHaveProperty("hostname");
    expect(entries()[0]).not.toHaveProperty("pid");
  });
});

describe("correlation id", () => {
  it("is added to every entry written inside a request context", async () => {
    const { log, entries } = captureLogs();

    await runWithCorrelationId("req-42", async () => {
      log.info("before");
      await Promise.resolve();
      log.warn("after");
    });

    expect(entries()).toEqual([
      expect.objectContaining({ correlationId: "req-42", msg: "before" }),
      expect.objectContaining({ correlationId: "req-42", msg: "after" }),
    ]);
  });

  it("is absent outside a request context", () => {
    const { log, entries } = captureLogs();

    log.info("startup");

    expect(entries()[0]).not.toHaveProperty("correlationId");
  });
});

describe("redaction", () => {
  it.each([
    ["an authorization header", { headers: { authorization: `Bearer ${SECRET}` } }],
    ["an Authorization header, whatever its case", { Authorization: `Bearer ${SECRET}` }],
    ["a cookie", { headers: { "set-cookie": `session=${SECRET}` } }],
    ["a token", { token: SECRET }],
    ["the API token of the environment", { env: { API_TOKEN: SECRET } }],
    ["an API key", { provider: { apiKey: SECRET } }],
    ["an API key header", { headers: { "x-api-key": SECRET } }],
    ["a provider key of the environment", { ANTHROPIC_API_KEY: SECRET }],
    ["a private key", { wallet: { privateKey: SECRET } }],
    ["a mnemonic", { mnemonic: SECRET }],
    ["a password", { password: SECRET }],
    ["a client secret", { clientSecret: SECRET }],
    ["the free text of an invoice", { invoiceText: SECRET }],
    ["a request body", { body: { note: SECRET } }],
    ["a document content", { document: { content: SECRET } }],
    ["a prompt", { prompt: SECRET }],
    ["a secret inside a list", { calls: [{ ok: true }, { token: SECRET }] }],
    ["a secret four levels deep", { a: { b: { c: { apiKey: SECRET } } } }],
  ])("never writes %s", (_case, fields) => {
    const { log, text } = captureLogs();

    log.info(fields, "request");

    expect(text()).not.toContain(SECRET);
    expect(text()).toContain(REDACTED);
  });

  it("never writes a secret carried by an error", () => {
    const { log, text, entries } = captureLogs();
    const error = Object.assign(new Error("Provider refused the call"), { apiKey: SECRET });

    log.error({ err: error }, "Model call failed");

    expect(text()).not.toContain(SECRET);
    expect(entries()[0]).toMatchObject({
      err: { type: "Error", message: "Provider refused the call", apiKey: REDACTED },
    });
  });

  it.each([
    ["a string", "disk full", "disk full"],
    ["an object", { reason: "disk full", token: SECRET }, { reason: "disk full", token: REDACTED }],
  ])("writes %s thrown in place of an error as it is, redacted", (_case, thrown, written) => {
    const { log, text, entries } = captureLogs();

    log.error({ err: thrown }, "Request failed");

    expect(text()).not.toContain(SECRET);
    expect(entries()[0]).toMatchObject({ err: written });
  });

  it("keeps what is not sensitive, next to what is", () => {
    const { log, entries } = captureLogs();

    log.info({
      caseId: "case-1",
      status: 401,
      usage: { inputTokens: 1200, outputTokens: 80 },
      suspiciousContent: true,
      receivedAt: new Date("2026-11-28T10:00:00.000Z"),
      token: SECRET,
    });

    expect(entries()[0]).toMatchObject({
      caseId: "case-1",
      status: 401,
      usage: { inputTokens: 1200, outputTokens: 80 },
      suspiciousContent: true,
      receivedAt: "2026-11-28T10:00:00.000Z",
      token: REDACTED,
    });
  });
});
