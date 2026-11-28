import { CaseParams } from "@/app/api/cases/schemas";
import { apiHandler } from "@/infrastructure/api-handler";
import { answerCase } from "@/infrastructure/composition/financing-service";

/** Locks the funds at the escrow of the receipt in force, then pays the supplier its amount. */
export const POST = apiHandler({ params: CaseParams }, ({ params }) =>
  answerCase((workflow) => workflow.advance(params.id)),
);
