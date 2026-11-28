import { CaseParams, HumanDecision } from "@/app/api/cases/schemas";
import { apiHandler } from "@/infrastructure/api-handler";
import { answerCase } from "@/infrastructure/composition/financing-service";
import type { HumanVerdict } from "@/workflows/decision";

/**
 * Approving and rejecting are one route with two verdicts: the same case, the same signed body,
 * the same answer. Built here once, through apiHandler like every route (rule 3).
 */
export function humanDecisionRoute(verdict: HumanVerdict) {
  return apiHandler({ params: CaseParams, body: HumanDecision }, ({ params, body }) =>
    answerCase((workflow) => workflow[verdict](params.id, body.approver)),
  );
}
