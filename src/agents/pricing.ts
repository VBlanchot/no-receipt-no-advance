/**
 * Public list prices of the models, and the cost of one request.
 *
 * Every price is a whole number of micro-USD (1 USD = 1 000 000 micro-USD) per million tokens:
 * $0.10 per million tokens is 100_000. No float enters a cost, so the figure written in a receipt
 * can be recomputed exactly. Batch and cache discounts are left out: we use neither.
 */

/** The day the price pages were read. Shown with every cost, so a stale table is visible. */
export const PRICE_SURVEY_DATE = "2026-11-28";

interface Rates {
  readonly inputMicroUsdPerMTok: number;
  readonly outputMicroUsdPerMTok: number;
}

interface ModelPrice extends Rates {
  readonly provider: string;
  readonly model: string;
  /**
   * Some providers price a request by the length of its prompt: strictly above the threshold, the
   * whole request (input and output) pays these rates instead.
   */
  readonly longPrompt?: Rates & { readonly overPromptTokens: number };
  /** Last day of an introductory price: the row is the price on the survey date, not after. */
  readonly validThrough?: string;
  /** False when the provider's own page no longer states the price: the UI must say so. */
  readonly confirmed: boolean;
  readonly source: string;
}

const ANTHROPIC_PRICING = "platform.claude.com/docs/en/about-claude/pricing";
const GEMINI_PRICING = "aistudio.google.com/docs/pricing.md";

export const PRICE_TABLE: readonly ModelPrice[] = [
  {
    provider: "anthropic",
    model: "claude-haiku-5-5",
    inputMicroUsdPerMTok: 100_000,
    outputMicroUsdPerMTok: 500_000,
    // Five times the base rates: the reason every request of ours stays under 100 000 tokens.
    longPrompt: {
      overPromptTokens: 100_000,
      inputMicroUsdPerMTok: 500_000,
      outputMicroUsdPerMTok: 2_500_000,
    },
    confirmed: true,
    source: ANTHROPIC_PRICING,
  },
  {
    provider: "anthropic",
    model: "claude-sonnet-5-5",
    inputMicroUsdPerMTok: 2_000_000,
    outputMicroUsdPerMTok: 10_000_000,
    confirmed: true,
    source: ANTHROPIC_PRICING,
  },
  {
    provider: "anthropic",
    model: "claude-opus-5-5",
    inputMicroUsdPerMTok: 4_000_000,
    outputMicroUsdPerMTok: 20_000_000,
    confirmed: true,
    source: ANTHROPIC_PRICING,
  },
  {
    provider: "mistral",
    model: "mistral-small-2603",
    inputMicroUsdPerMTok: 150_000,
    outputMicroUsdPerMTok: 600_000,
    confirmed: true,
    source: "docs.mistral.ai/models/mistral-small-4-0-26-03",
  },
  {
    // Deprecated on 2026-10-31: Mistral removed the price from the model page.
    provider: "mistral",
    model: "mistral-large-2512",
    inputMicroUsdPerMTok: 500_000,
    outputMicroUsdPerMTok: 1_500_000,
    confirmed: false,
    source: "project brief of 2026-11-28; mistral.ai/pricing FAQ, which names no model version",
  },
  {
    provider: "google",
    model: "gemini-3.8-flash",
    inputMicroUsdPerMTok: 750_000,
    outputMicroUsdPerMTok: 3_750_000,
    validThrough: "2026-12-31",
    confirmed: true,
    source: GEMINI_PRICING,
  },
  {
    provider: "google",
    model: "gemini-4-argon",
    inputMicroUsdPerMTok: 2_000_000,
    outputMicroUsdPerMTok: 10_000_000,
    validThrough: "2026-11-30",
    confirmed: true,
    source: GEMINI_PRICING,
  },
  {
    provider: "openai",
    model: "gpt-6.1-terra",
    inputMicroUsdPerMTok: 1_000_000,
    outputMicroUsdPerMTok: 5_000_000,
    // "More than 272K input tokens": twice the input rate, 1.5 times the output rate.
    longPrompt: {
      overPromptTokens: 272_000,
      inputMicroUsdPerMTok: 2_000_000,
      outputMicroUsdPerMTok: 7_500_000,
    },
    confirmed: true,
    source: "developers.openai.com/api/docs/models/gpt-6.1-terra",
  },
  {
    provider: "openai",
    model: "gpt-6.1-sol",
    inputMicroUsdPerMTok: 2_000_000,
    outputMicroUsdPerMTok: 10_000_000,
    confirmed: true,
    source: "developers.openai.com/api/docs/pricing",
  },
];

/** A local model runs on our own machine: no provider bills it, whatever its name. */
const LOCAL_PROVIDER = "ollama";
const TOKENS_PER_PRICE_UNIT = 1_000_000n;

/** A cost we cannot compute is refused: a silent 0 would make an unpriced model look free. */
export class UnpricedModelError extends Error {
  readonly provider: string;
  readonly model: string;

  constructor(provider: string, model: string) {
    super(`No price for ${provider}/${model} in the table surveyed on ${PRICE_SURVEY_DATE}.`);
    this.name = "UnpricedModelError";
    this.provider = provider;
    this.model = model;
  }
}

function priceOf(provider: string, model: string): ModelPrice {
  const price = PRICE_TABLE.find((row) => row.provider === provider && row.model === model);
  if (price === undefined) {
    throw new UnpricedModelError(provider, model);
  }
  return price;
}

function ratesFor(price: ModelPrice, promptTokens: number): Rates {
  const { longPrompt } = price;
  return longPrompt !== undefined && promptTokens > longPrompt.overPromptTokens
    ? longPrompt
    : price;
}

/** A counter (tokens, micro-USD) is whole and never negative: anything else is refused, not rounded. */
export function wholeCount(value: number, name: string): bigint {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${name} must be a whole, non-negative number, got ${value}.`);
  }
  return BigInt(value);
}

/** The receipt stores its counters as JSON integers, which are exact only up to 2^53 - 1. */
export function exactNumber(value: bigint, name: string): number {
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new RangeError(`${name} of ${value} cannot be held as an exact integer.`);
  }
  return Number(value);
}

/**
 * The cost of ONE request, in whole micro-USD. Prompt-length tiers are decided per request, so a
 * case is the sum of its calls, never one call on summed tokens.
 *
 * `inputTokens` is the whole prompt as the provider counts it (cache reads and writes included, if
 * caching is ever switched on): that total is what the tier threshold is compared to.
 *
 * Rounding: the exact cost is rounded UP to the next micro-USD, so a cost is never under-reported.
 * Summed over a case, the excess is below one micro-USD per request.
 */
export function costMicroUsd(call: {
  provider: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
}): number {
  const inputTokens = wholeCount(call.inputTokens, "inputTokens");
  const outputTokens = wholeCount(call.outputTokens, "outputTokens");
  if (call.provider === LOCAL_PROVIDER) {
    return 0;
  }
  const rates = ratesFor(priceOf(call.provider, call.model), call.inputTokens);
  const millionths =
    inputTokens * BigInt(rates.inputMicroUsdPerMTok) +
    outputTokens * BigInt(rates.outputMicroUsdPerMTok);
  const microUsd = (millionths + TOKENS_PER_PRICE_UNIT - 1n) / TOKENS_PER_PRICE_UNIT;
  return exactNumber(microUsd, "costMicroUsd");
}
