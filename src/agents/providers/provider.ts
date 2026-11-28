/**
 * The one contract every model provider is adapted to: a system prompt, a user prompt and a JSON
 * Schema go in; a JSON text and the tokens it cost come out. Sampling settings are absent on
 * purpose: "temperature 0" is refused by several providers, so no adapter may promise it.
 */

export type JsonSchema = Readonly<Record<string, unknown>>;

export interface CompletionRequest {
  readonly system: string;
  readonly user: string;
  /** The answer's shape, in standard JSON Schema: each adapter sends the part its API accepts. */
  readonly schema: JsonSchema;
}

/** Tokens as the provider bills them: the whole prompt on one side, the whole answer on the other. */
export interface TokenUsage {
  readonly inputTokens: number;
  readonly outputTokens: number;
}

/** `text` is the model's raw JSON: it is parsed and validated by the caller, never trusted here. */
export interface Completion extends TokenUsage {
  readonly text: string;
}

/** An adapter is bound to one model, so a trace can always name who answered. */
export interface ProviderAdapter {
  readonly provider: string;
  readonly model: string;
  complete(request: CompletionRequest): Promise<Completion>;
}

type ProviderFailure = "network" | "http" | "malformed" | "no-answer" | "invalid-output";

/**
 * The only way a provider call fails. `usage` is set when the provider billed the call before it
 * failed (a refusal, a cut-off answer, an unusable JSON), so the cost counter never under-reports.
 */
export class ProviderError extends Error {
  readonly kind: ProviderFailure;
  readonly usage: TokenUsage | undefined;

  constructor(kind: ProviderFailure, message: string, usage?: TokenUsage) {
    super(message);
    this.name = "ProviderError";
    this.kind = kind;
    this.usage = usage;
  }
}
