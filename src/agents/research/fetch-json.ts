import type { z } from "zod";

export type SourceFailure =
  | { readonly reason: "network" }
  | { readonly reason: "timeout" }
  | { readonly reason: "http"; readonly status: number }
  | { readonly reason: "malformed" };

/**
 * A research source that is down, rate-limited or changed must not crash a financing decision:
 * a failure is a value the caller has to look at, not an exception it may forget to catch. A
 * source with a failure of its own (a model that is not installed) names it as `Failure`.
 */
export type SourceResult<Value, Failure = SourceFailure> =
  { readonly ok: true; readonly value: Value } | { readonly ok: false; readonly failure: Failure };

function failed(failure: SourceFailure): { readonly ok: false; readonly failure: SourceFailure } {
  return { ok: false, failure };
}

/** What `fetch` throws when the signal of AbortSignal.timeout fires. */
function isTimeout(error: unknown): boolean {
  return error instanceof Error && error.name === "TimeoutError";
}

/**
 * The one way a research source is read: one request (a GET unless `init` says otherwise), then
 * the body goes through a schema before any code uses it. `fetch` is a parameter so tests replay
 * captured replies and never touch the network.
 */
export async function fetchJson<Schema extends z.ZodType>(
  fetchImpl: typeof fetch,
  url: string,
  schema: Schema,
  init?: RequestInit,
): Promise<SourceResult<z.output<Schema>>> {
  let response: Response;
  try {
    response = await fetchImpl(url, init);
  } catch (error) {
    return failed({ reason: isTimeout(error) ? "timeout" : "network" });
  }
  if (!response.ok) {
    return failed({ reason: "http", status: response.status });
  }
  // A body that is not JSON becomes undefined, which no source schema accepts.
  const parsed = schema.safeParse(await response.json().catch(() => undefined));
  return parsed.success ? { ok: true, value: parsed.data } : failed({ reason: "malformed" });
}
