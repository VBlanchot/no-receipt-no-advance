/**
 * How a page talks to the API: the same routes as any client, with the bearer token its server
 * component handed over (docs/adr/0003-demo-auth.md). No rule lives here: a request names a path
 * and a body, and comes back as what the route answered, or as the reason it refused.
 */
import { z } from "zod";

export interface Api {
  readonly fetchImpl: typeof fetch;
  readonly token: string;
}

export interface ApiRequest {
  readonly path: string;
  readonly body: object;
}

export type ApiAnswer<Answer> =
  { readonly ok: true; readonly answer: Answer } | { readonly ok: false; readonly message: string };

/** The single error format of the API. Its message is written to be shown. */
const Refusal = z.object({ error: z.object({ message: z.string() }) });

/** A failure that is not a refusal of the API (a proxy page, a crash) still gets a sentence. */
async function refusalOf(response: Response): Promise<string> {
  const body: unknown = await response.json().catch(() => undefined);
  const refusal = Refusal.safeParse(body);
  return refusal.success
    ? refusal.data.error.message
    : `The server gave an unreadable answer (HTTP ${response.status}).`;
}

/**
 * Never throws: a refusal is something to show (an early expiry, a second advance, a transaction
 * id that is not one), so it comes back as an answer. A success is read as the caller's type
 * without a second schema: it comes from our own route, whose answer type the caller imports.
 */
export async function askApi<Answer>(
  { fetchImpl, token }: Api,
  request: ApiRequest,
): Promise<ApiAnswer<Answer>> {
  try {
    const response = await fetchImpl(request.path, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify(request.body),
    });
    return response.ok
      ? { ok: true, answer: (await response.json()) as Answer }
      : { ok: false, message: await refusalOf(response) };
  } catch {
    return { ok: false, message: "The server did not answer." };
  }
}
