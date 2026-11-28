import { demoCatalogue } from "@/agents/demo-cases";
import { apiHandler } from "@/infrastructure/api-handler";

/** The demo invoices, without their frozen answers: a decision only exists once a case is opened. */
export const GET = apiHandler({}, demoCatalogue);
