import { z } from "zod";

import { Bps, Hash32, Score, Siren, Sompi, TestnetAddress } from "@/domain/entities";
import { canonicalJson, sha256Hex } from "@/financing-ledger/receipt";
import { SCREEN_RULES_HASH } from "@/governance/input-screen";

const ScoreBand = z.strictObject({ minScore: Score, rateBps: Bps });

/**
 * Highest score first, each band paying no more than the one above it and none above the cap: a
 * lower score can never earn a higher rate.
 */
const ScoreBands = z
  .array(ScoreBand)
  .min(1)
  .refine(
    (bands) =>
      bands.slice(1).every(({ minScore, rateBps }, at) => {
        const above = bands[at];
        return above !== undefined && minScore < above.minScore && rateBps <= above.rateBps;
      }),
    "Score bands go from the highest score down, and their rates never rise.",
  );

/**
 * Every business rule of an advance, as data: the model only proposes, this decides (rule 1).
 * Strict, because a rule the code does not know would be dropped before hashing and the receipt
 * would then point to rules that never applied.
 */
export const GovernancePolicy = z
  .strictObject({
    /** Bumped by hand at each change of the rules; the hash catches a forgotten bump. */
    version: z.int().min(1),
    advanceRateCapBps: Bps.default(9_000),
    /**
     * The rate a score earns: the model's own rate is followed only below it. A model talked into a
     * full rate gains nothing, and under the lowest band there is no advance at all.
     */
    scoreBands: ScoreBands.default([
      { minScore: 80, rateBps: 9_000 },
      { minScore: 60, rateBps: 7_000 },
    ]),
    invoiceCapSompi: Sompi,
    /** An advance strictly above this amount waits for a human. */
    approvalThresholdSompi: Sompi,
    /** Taken on the invoice amount at repayment, on top of the advance. */
    financierFeeBps: Bps.default(200),
    /**
     * The hash of the tables of the input screen, the only rules that live in code and not in this
     * object. Governance refuses to decide under a policy that names other tables than the ones
     * running, so the hash in a receipt always names the screen that applied.
     */
    screenRulesHash: Hash32.default(SCREEN_RULES_HASH),
    /** Supplier SIREN to its usual Kaspa address: an advance never leaves for another one. */
    supplierWhitelist: z.record(Siren, TestnetAddress),
  })
  .refine(
    ({ scoreBands, advanceRateCapBps }) =>
      scoreBands.every(({ rateBps }) => rateBps <= advanceRateCapBps),
    "No score band pays above the rate cap.",
  );
export type GovernancePolicy = z.infer<typeof GovernancePolicy>;

/**
 * The rules in force. The supplier is the demo one (LEON GROSSE, "BatiPro" in the story) with a
 * throwaway testnet address. An advance above 1 000 KAS waits for a human; none exceeds 50 000 KAS.
 * The threshold is sized for the testnet: the large demo invoice has to cross it with an advance
 * that a faucet-funded wallet can still pay.
 */
export const CURRENT_POLICY: GovernancePolicy = GovernancePolicy.parse({
  version: 6,
  invoiceCapSompi: 5_000_000_000_000n,
  approvalThresholdSompi: 100_000_000_000n,
  supplierWhitelist: {
    "745420653": "kaspatest:qpfr6wyqamu5u7rfrp43700f72chrxq57fjauylwc6650jhftk32ql69ad7tt",
  },
});

/** The rate the score earns, from its band; null under the lowest band. */
export function scoreRateBps(policy: GovernancePolicy, score: number): number | null {
  return policy.scoreBands.find(({ minScore }) => score >= minScore)?.rateBps ?? null;
}

/**
 * Written in the receipt (model.policyHash) so a decision names the rules it was made under: the
 * data of this object, the screen tables by their hash, and the code that applies them by the
 * version, bumped with that code. The code itself is not hashed: a forgotten bump goes unseen.
 * JCS cannot carry a bigint, so the amounts are hashed as decimal strings, like everywhere else.
 */
export function policyHash(policy: GovernancePolicy): string {
  return sha256Hex(
    canonicalJson({
      ...policy,
      invoiceCapSompi: policy.invoiceCapSompi.toString(),
      approvalThresholdSompi: policy.approvalThresholdSompi.toString(),
    }),
  );
}
