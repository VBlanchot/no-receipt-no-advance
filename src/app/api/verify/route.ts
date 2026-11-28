import { z } from "zod";

import { Hash32 } from "@/domain/entities";
import { apiHandler } from "@/infrastructure/api-handler";
import { financingService } from "@/infrastructure/composition/financing-service";
import { checkReceipt } from "@/workflows/verification";

/**
 * The receipt is any JSON object: whether it is a receipt is the first check, answered like the
 * others, so a receipt damaged by one character gets its list of broken checks and not a 400.
 */
const Claim = z.object({
  receipt: z.record(z.string(), z.unknown()),
  expectedHash: Hash32.optional(),
  txid: Hash32.optional(),
});

/** Checks a receipt against the cases on record and the active ledger, which the answer names. */
export const POST = apiHandler({ body: Claim }, async ({ body }) => {
  const { workflow, ledger } = await financingService();
  const records = { ledger, findCase: (caseId: string) => workflow.findCase(caseId) };
  const checks = await checkReceipt(records, body);
  return {
    ledger: { mode: ledger.mode, escrowMode: ledger.escrowMode },
    verified: checks.every(({ ok }) => ok),
    checks,
  };
});
