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
   * The bearer token every API route requires. Optional so the app builds and the tests run with
   * no secret; while it is unset, apiHandler refuses every request instead of running open.
   */
  API_TOKEN: z.string().optional(),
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
