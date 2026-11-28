import { CaseParams, Repayment } from "@/app/api/cases/schemas";
import { apiHandler } from "@/infrastructure/api-handler";
import { answerCase } from "@/infrastructure/composition/financing-service";

/** The debtor paid: governance splits it, the financier first, the supplier the balance. */
export const POST = apiHandler({ params: CaseParams, body: Repayment }, ({ params, body }) =>
  answerCase((workflow) => workflow.repay(params.id, body.paidSompi)),
);
