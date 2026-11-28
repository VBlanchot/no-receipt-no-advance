import type { z } from "zod";

import { demoSubmission } from "@/agents/demo-cases";
import { Submission } from "@/app/api/cases/schemas";
import { apiHandler } from "@/infrastructure/api-handler";
import { answerCase } from "@/infrastructure/composition/financing-service";
import { DomainError } from "@/infrastructure/errors";

/** A demo case is submitted by its key, so the demo needs no free-text entry. */
function submissionOf(body: z.output<typeof Submission>) {
  if ("invoice" in body) {
    return body;
  }
  const demo = demoSubmission(body.demoCase);
  if (demo === null) {
    throw new DomainError("VALIDATION", "Invalid body: demoCase.");
  }
  return demo;
}

/** Submits an invoice: research, model proposal, governance, and the decision receipt. */
export const POST = apiHandler({ body: Submission }, ({ body }) => {
  const { invoice, documentText } = submissionOf(body);
  return answerCase((workflow) => workflow.submit(invoice, documentText));
});
