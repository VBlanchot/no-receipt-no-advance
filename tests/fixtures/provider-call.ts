import { expect, it, type Mock, vi } from "vitest";
import { z } from "zod";

import type { ProviderAdapter } from "@/agents/providers/provider";
import { RiskAssessment } from "@/domain/entities";

// What every provider adapter test needs: the request of the risk agent, a fake fetch, and the
// failures all adapters inherit from the shared transport.

export const request = {
  system: "You assess invoices.",
  user: "Invoice FA-2026-0042, 10 000 KAS.",
  schema: z.toJSONSchema(RiskAssessment),
};

type FakeFetch = Mock<typeof fetch>;
type Build = (fetchFn: typeof fetch) => ProviderAdapter;

/** A fake fetch that answers every call with this status and this JSON body. */
export function answering(status: number, body: unknown): FakeFetch {
  return vi.fn<typeof fetch>(() => Promise.resolve(new Response(JSON.stringify(body), { status })));
}

/** What the adapter under test sends for `request`: nothing leaves the machine. */
export async function sentBy(build: Build, answer: unknown) {
  const fetchFn = answering(200, answer);
  await build(fetchFn).complete(request);
  const [url, init] = fetchFn.mock.calls[0] ?? [];
  return { url, init, body: JSON.parse(String(init?.body)) as Record<string, unknown> };
}

/** Every keyword used anywhere in a JSON Schema, property names excluded. */
export function keywordsOf(schema: unknown): string[] {
  if (typeof schema !== "object" || schema === null) {
    return [];
  }
  const { properties = {}, items, ...rest } = schema as Record<string, unknown>;
  const used = [
    ...Object.keys(rest),
    ...("properties" in schema ? ["properties"] : []),
    ...Object.values(properties as object).flatMap(keywordsOf),
    ...(items === undefined ? [] : ["items", ...keywordsOf(items)]),
  ];
  return [...new Set(used)].sort();
}

/** The transport failures, checked through each adapter: none may swallow or reword them. */
export function itFailsLikeEveryAdapter(build: Build): void {
  it("fails as malformed when the body is not JSON", async () => {
    const fetchFn = vi.fn<typeof fetch>(() => Promise.resolve(new Response("<html>502</html>")));

    await expect(build(fetchFn).complete(request)).rejects.toMatchObject({ kind: "malformed" });
  });

  it("fails as malformed, with no tokens to bill, on a JSON null", async () => {
    await expect(build(answering(200, null)).complete(request)).rejects.toMatchObject({
      name: "ProviderError",
      kind: "malformed",
      usage: undefined,
    });
  });

  it("fails as a network error when the API cannot be reached", async () => {
    const fetchFn = vi.fn<typeof fetch>(() => Promise.reject(new TypeError("fetch failed")));

    await expect(build(fetchFn).complete(request)).rejects.toMatchObject({ kind: "network" });
  });
}

export function itNeverShowsTheKey(build: Build, apiKey: string): void {
  it.each([
    ["a network error", () => Promise.reject(new Error(`connect failed, key=${apiKey}`))],
    ["an error body", () => Promise.resolve(new Response(`key ${apiKey}`, { status: 401 }))],
  ])("never shows the API key in %s", async (_case, respond) => {
    const failure: unknown = await build(vi.fn<typeof fetch>(respond))
      .complete(request)
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(Error);
    expect(`${String(failure)} ${String((failure as Error).stack)}`).not.toContain(apiKey);
  });
}
