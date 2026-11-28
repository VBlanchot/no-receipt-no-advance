import { describe, expect, it } from "vitest";
import { z } from "zod";

import { fetchJson } from "@/agents/research/fetch-json";

import { hanging } from "../../../fixtures/research/fake-server";

const URL = "https://source.example/records";
const Body = z.object({ total: z.int() });

function replying(body: string, status = 200): typeof fetch {
  return async () => new Response(body, { status });
}

describe("fetchJson", () => {
  it("returns the validated body, without the keys the schema does not declare", async () => {
    const requested: unknown[] = [];
    const fake: typeof fetch = async (url) => {
      requested.push(url);
      return new Response(JSON.stringify({ total: 3, officer: "A PERSON" }));
    };

    await expect(fetchJson(fake, URL, Body)).resolves.toEqual({ ok: true, value: { total: 3 } });
    expect(requested).toEqual([URL]);
  });

  it("sends the request options it is given, for a source that is asked by POST", async () => {
    const sent: unknown[] = [];
    const fake: typeof fetch = async (_url, init) => {
      sent.push(init);
      return new Response(JSON.stringify({ total: 3 }));
    };
    const init = { method: "POST", body: JSON.stringify({ query: "x" }) };

    await expect(fetchJson(fake, URL, Body, init)).resolves.toEqual({
      ok: true,
      value: { total: 3 },
    });
    expect(sent).toEqual([init]);
  });

  it.each([400, 429, 500])("reports HTTP %i as a typed failure", async (status) => {
    const result = await fetchJson(replying('{"total":3}', status), URL, Body);

    expect(result).toEqual({ ok: false, failure: { reason: "http", status } });
  });

  it("reports an unreachable source instead of throwing", async () => {
    const offline: typeof fetch = async () => {
      throw new TypeError("fetch failed");
    };

    await expect(fetchJson(offline, URL, Body)).resolves.toEqual({
      ok: false,
      failure: { reason: "network" },
    });
  });

  it("tells a source that took too long from one that is unreachable", async () => {
    await expect(
      fetchJson(hanging, URL, Body, { signal: AbortSignal.timeout(10) }),
    ).resolves.toEqual({ ok: false, failure: { reason: "timeout" } });
  });

  it.each([
    ["a body that is not JSON", "<html>Bad gateway</html>"],
    ["a body cut in the middle", '{"total":'],
    ["JSON of another shape", '{"total":"three"}'],
  ])("reports %s as malformed", async (_case, body) => {
    await expect(fetchJson(replying(body), URL, Body)).resolves.toEqual({
      ok: false,
      failure: { reason: "malformed" },
    });
  });
});
