import { describe, expect, it } from "vitest";
import { z } from "zod";

import { fetchJson } from "@/agents/research/fetch-json";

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
