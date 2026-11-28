import { z } from "zod";

import { Bps, Siren, Sompi, TestnetAddress } from "@/domain/entities";
import { canonicalJson, sha256Hex } from "@/financing-ledger/receipt";

/**
 * Every business rule of an advance, as data: the model only proposes, this decides (rule 1).
 * Strict, because a rule the code does not know would be dropped before hashing and the receipt
 * would then point to rules that never applied.
 */
export const GovernancePolicy = z.strictObject({
  /** Bumped by hand at each change of the rules; the hash catches a forgotten bump. */
  version: z.int().min(1),
  advanceRateCapBps: Bps.default(9_000),
  invoiceCapSompi: Sompi,
  /** An advance strictly above this amount waits for a human. */
  approvalThresholdSompi: Sompi,
  /** Taken on the invoice amount at repayment, on top of the advance. */
  financierFeeBps: Bps.default(200),
  /** Supplier SIREN to its usual Kaspa address: an advance never leaves for another one. */
  supplierWhitelist: z.record(Siren, TestnetAddress),
});
export type GovernancePolicy = z.infer<typeof GovernancePolicy>;

/**
 * The rules in force. The supplier is the demo one (LEON GROSSE, "BatiPro" in the story) with a
 * throwaway testnet address. An advance above 1 000 KAS waits for a human; none exceeds 50 000 KAS.
 * The threshold is sized for the testnet: the large demo invoice has to cross it with an advance
 * that a faucet-funded wallet can still pay.
 */
export const CURRENT_POLICY: GovernancePolicy = GovernancePolicy.parse({
  version: 3,
  invoiceCapSompi: 5_000_000_000_000n,
  approvalThresholdSompi: 100_000_000_000n,
  supplierWhitelist: {
    "745420653": "kaspatest:qpfr6wyqamu5u7rfrp43700f72chrxq57fjauylwc6650jhftk32ql69ad7tt",
  },
});

/**
 * Written in the receipt (model.policyHash) so a decision names the exact rules it was made under.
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
