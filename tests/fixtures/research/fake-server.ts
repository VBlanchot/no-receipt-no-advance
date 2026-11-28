/** One request as the fake server saw it: enough to assert what was sent, and where. */
export interface SeenRequest {
  readonly method: string;
  readonly url: string;
  readonly body: unknown;
}

type Handler = (request: SeenRequest) => Response | Promise<Response>;

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

/**
 * A fake `fetch` that answers by URL prefix and records every request. A URL with no route throws,
 * so a test can never reach the network by accident.
 */
export function fakeServer(routes: Record<string, Handler>) {
  const requests: SeenRequest[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = String(input);
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
    const request = { method: init?.method ?? "GET", url, body };
    requests.push(request);
    const route = Object.entries(routes).find(([prefix]) => url.startsWith(prefix));
    if (route === undefined) {
      throw new Error(`No fake route for ${url}`);
    }
    return route[1](request);
  };
  return { fetchImpl, requests };
}

/** A source that never answers: the request only ends when its own signal aborts it. */
export const hanging: typeof fetch = (_url, init) =>
  new Promise((_resolve, reject) => {
    init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
  });
