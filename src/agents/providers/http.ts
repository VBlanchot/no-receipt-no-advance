import { ProviderError } from "@/agents/providers/provider";

/** A model that thinks can take tens of seconds. Past this, the seed answers: a demo never hangs. */
const TIMEOUT_MS = 60_000;
/** Enough of an error body to read the provider's error type, without logging a whole page. */
const ERROR_BODY_CHARS = 300;

interface JsonPost {
  readonly url: string;
  /** The provider's own headers. The content type is added here: the body is always JSON. */
  readonly headers: Readonly<Record<string, string>>;
  readonly body: unknown;
  /** The API key, if the server asks for one. It is removed from every error message. */
  readonly secret: string | undefined;
}

function redact(message: string, secret: string | undefined): string {
  return secret === undefined ? message : message.replaceAll(secret, "[redacted]");
}

/** A body that stops half-way is a network failure too, so it is read inside the same guard. */
async function exchange(fetchFn: typeof fetch, post: JsonPost) {
  try {
    const response = await fetchFn(post.url, {
      method: "POST",
      headers: { ...post.headers, "content-type": "application/json" },
      body: JSON.stringify(post.body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    return { ok: response.ok, status: response.status, text: await response.text() };
  } catch (error) {
    // Only the text of the error is kept: the error itself may hold the request and its headers.
    const message = `The request failed before any answer: ${String(error)}`;
    throw new ProviderError("network", redact(message, post.secret));
  }
}

/**
 * The transport shared by the provider adapters: one POST, and every way it can fail turned into
 * a ProviderError (network, http, malformed). The answer is returned as unknown: its shape is the
 * adapter's to validate.
 */
export async function postJson(fetchFn: typeof fetch, post: JsonPost): Promise<unknown> {
  const { ok, status, text } = await exchange(fetchFn, post);
  if (!ok) {
    const excerpt = text.slice(0, ERROR_BODY_CHARS);
    throw new ProviderError("http", redact(`HTTP ${status}: ${excerpt}`, post.secret));
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new ProviderError("malformed", "The response body is not JSON.");
  }
}
