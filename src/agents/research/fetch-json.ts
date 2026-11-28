import type { z } from "zod";

type SourceFailure =
  | { readonly reason: "network" }
  | { readonly reason: "http"; readonly status: number }
  | { readonly reason: "malformed" };

/**
 * A research source that is down, rate-limited or changed must not crash a financing decision:
 * a failure is a value the caller has to look at, not an exception it may forget to catch.
 */
export type SourceResult<Value> =
  | { readonly ok: true; readonly value: Value }
  | { readonly ok: false; readonly failure: SourceFailure };

function failed(failure: SourceFailure): { readonly ok: false; readonly failure: SourceFailure } {
  return { ok: false, failure };
}

/**
 * The one way a research source is read: GET, then the body goes through a schema before any code
 * uses it. `fetch` is a parameter so tests replay captured replies and never touch the network.
 */
export async function fetchJson<Schema extends z.ZodType>(
  fetchImpl: typeof fetch,
  url: string,
  schema: Schema,
): Promise<SourceResult<z.output<Schema>>> {
  let response: Response;
  try {
    response = await fetchImpl(url);
  } catch {
    return failed({ reason: "network" });
  }
  if (!response.ok) {
    return failed({ reason: "http", status: response.status });
  }
  // A body that is not JSON becomes undefined, which no source schema accepts.
  const parsed = schema.safeParse(await response.json().catch(() => undefined));
  return parsed.success ? { ok: true, value: parsed.data } : failed({ reason: "malformed" });
}
