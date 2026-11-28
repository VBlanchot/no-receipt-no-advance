import { z } from "zod";

export const CaseStatus = z.enum([
  "SCORED",
  "PENDING_APPROVAL",
  "APPROVED",
  "REFUSED",
  "ADVANCED",
  "REPAID",
  "EXPIRED",
]);
export type CaseStatus = z.infer<typeof CaseStatus>;

/** Shown in the UI at every step: a payload fallback is never presented as a covenant (rule 7). */
export const EscrowMode = z.enum(["covenant", "payload"]);
export type EscrowMode = z.infer<typeof EscrowMode>;

/** Written in the receipt, so a frozen answer can never pass for a live model call. */
export const DecisionSource = z.enum(["seed", "live", "seed-fallback"]);
export type DecisionSource = z.infer<typeof DecisionSource>;

export const Decision = z.enum(["grant", "refuse"]);
export type Decision = z.infer<typeof Decision>;
