import { CaseParams } from "@/app/api/cases/schemas";
import { apiHandler } from "@/infrastructure/api-handler";
import { answerCase } from "@/infrastructure/composition/financing-service";

export const GET = apiHandler({ params: CaseParams }, ({ params }) =>
  answerCase((workflow) => workflow.getCase(params.id)),
);
