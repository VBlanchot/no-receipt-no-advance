import { humanDecisionRoute } from "@/app/api/cases/human-decision-route";

/** A human releases a decision governance held back: a new receipt is chained, none is edited. */
export const POST = humanDecisionRoute("approve");
