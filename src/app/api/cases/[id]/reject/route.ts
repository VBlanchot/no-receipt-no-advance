import { humanDecisionRoute } from "@/app/api/cases/human-decision-route";

/** A human stops a decision governance held back: the chained receipt advances nothing. */
export const POST = humanDecisionRoute("reject");
