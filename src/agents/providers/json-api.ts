import { z } from "zod";

import { postJson } from "@/agents/providers/http";
import {
  type Completion,
  type CompletionRequest,
  type ProviderAdapter,
  ProviderError,
  type TokenUsage,
} from "@/agents/providers/provider";

/**
 * The part every provider adapter shares. All these APIs work the same way: one POST of a JSON
 * body, one JSON answer holding a text, a stop reason and token counters. An adapter only says
 * what its API calls these things; the sequence and the failures are written once, here.
 */

/** A token counter as every API reports it: a whole number, never negative. */
export const TokenCount = z.int().min(0);

/** What any provider needs to be called: the model to ask, and the fetch to go through. */
export interface ModelAccess {
  readonly model: string;
  readonly fetch: typeof fetch;
}

/** A hosted provider also needs its key. A local one has none. */
export interface KeyedAccess extends ModelAccess {
  readonly apiKey: string;
}

type Endpoint = ModelAccess & {
  readonly apiKey?: string;
  readonly url: string;
  /** The headers that carry the key and the API version. The content type is always JSON. */
  readonly headers: Readonly<Record<string, string>>;
};

/** What an adapter reads in a well-formed response, in the provider's own words. */
interface Answer {
  readonly text: string | null | undefined;
  readonly stopReason: string | null | undefined;
  readonly tokens: TokenUsage;
}

/** Everything that differs from one provider's API to the next. */
export interface JsonApi<Response> {
  readonly provider: string;
  /** The stop reason of an answer that ran to its end. Any other is a refusal or a cut-off. */
  readonly finished: string;
  readonly response: z.ZodType<Response>;
  body(model: string, request: CompletionRequest): unknown;
  answer(response: Response): Answer;
}

function completionOf<Response>(api: JsonApi<Response>, body: unknown): Completion {
  const response = api.response.safeParse(body);
  if (!response.success) {
    const message = `The response is not the documented answer of the ${api.provider} API.`;
    throw new ProviderError("malformed", message);
  }
  const { text, stopReason, tokens } = api.answer(response.data);
  // A refusal or a cut-off answers HTTP 200 too, with a text that may not follow the schema. The
  // provider bills it all the same, so the error carries the tokens.
  if (stopReason !== api.finished || typeof text !== "string") {
    const reason = `The model gave no complete answer (stop reason: ${String(stopReason)}).`;
    throw new ProviderError("no-answer", reason, tokens);
  }
  return { text, ...tokens };
}

export function jsonApiProvider<Response>(
  api: JsonApi<Response>,
  endpoint: Endpoint,
): ProviderAdapter {
  const { model, url, headers, apiKey } = endpoint;
  return {
    provider: api.provider,
    model,
    async complete(request) {
      const post = { url, headers, body: api.body(model, request), secret: apiKey };
      return completionOf(api, await postJson(endpoint.fetch, post));
    },
  };
}
