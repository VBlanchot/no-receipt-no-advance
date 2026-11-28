import { CaseParams } from "@/app/api/cases/schemas";
import { apiHandler } from "@/infrastructure/api-handler";
import { answerCase } from "@/infrastructure/composition/financing-service";

/** After the deadline, funds that were locked and never released go back to the financier. */
export const POST = apiHandler({ params: CaseParams }, ({ params }) =>
  answerCase((workflow) => workflow.expire(params.id)),
);
