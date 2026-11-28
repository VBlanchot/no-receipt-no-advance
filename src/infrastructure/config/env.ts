import { z } from "zod";

/**
 * Environment configuration, validated once at the boundary.
 *
 * Safety invariant enforced in code, never in a prompt: the ledger is testnet only.
 * Any network id that is not `testnet-N` is rejected, so mainnet funds can never be touched.
 */
const envSchema = z.object({
  LEDGER: z.enum(["mock", "kaspa"]).default("mock"),
  KASPA_NETWORK: z
    .string()
    .regex(/^testnet-\d+$/, "Testnet only: mainnet and real funds are refused.")
    .default("testnet-10"),
  /**
   * Where the financier's key file is, read for `LEDGER=kaspa` only. A path, never the key: the
   * key stays in a file outside the repository, out of the environment and of the logs.
   */
  KASPA_FINANCIER_KEY_FILE: z.string().optional(),
  /**
   * The bearer token every API route requires. Optional so the app builds and the tests run with
   * no secret; while it is unset, apiHandler refuses every request instead of running open.
   */
  API_TOKEN: z.string().optional(),
  /**
   * Layer 3 of the company research: a self-hosted Vane answers web searches. Every value has a
   * default, and a Vane that is not running is a recorded failure: the official layers still answer.
   * Not z.httpUrl(): it refuses `localhost`, which is where Vane runs.
   */
  VANE_URL: z.url({ protocol: /^https?$/ }).default("http://localhost:3000"),
  /** Model keys as GET /api/providers lists them. The provider ids are resolved at run time. */
  VANE_CHAT_MODEL: z.string().default("claude-haiku-5-5"),
  VANE_EMBEDDING_MODEL: z.string().default("mixedbread-ai/mxbai-embed-large-v1"),
  /**
   * A quality search was measured between 85 s and 250 s. Node itself stops waiting for the
   * response headers after 300 s, so a longer limit could never apply.
   */
  VANE_TIMEOUT_MS: z.coerce.number().int().positive().max(300_000).default(300_000),
  // All optional: with no provider or no key the app answers from its frozen seed, offline.
  AI_PROVIDER: z.enum(["anthropic", "google", "openai", "mistral", "ollama"]).optional(),
  AI_MODEL: z.string().optional(),
  ANTHROPIC_API_KEY: z.string().optional(),
  GOOGLE_API_KEY: z.string().optional(),
  OPENAI_API_KEY: z.string().optional(),
  MISTRAL_API_KEY: z.string().optional(),
});

export type Env = z.infer<typeof envSchema>;

type RawEnv = Record<string, string | undefined>;

/** Blank values in `.env` mean "not set", so the defaults apply. */
function dropBlank(source: RawEnv): RawEnv {
  return Object.fromEntries(Object.entries(source).filter(([, value]) => value?.trim()));
}

export function loadEnv(source: RawEnv = process.env): Env {
  return envSchema.parse(dropBlank(source));
}
