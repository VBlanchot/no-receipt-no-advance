import { Invoice, RiskAssessment } from "@/domain/entities";

/** A company is researched by the SIREN written on the invoice: one definition of its shape. */
export const Siren = Invoice.shape.supplierSiren;

/**
 * A fact with the severity its source suggests. It has the shape of a finding of the risk
 * assessment, so the model can cite it as it is. The severity is a hint: no cap depends on it.
 */
export type Finding = RiskAssessment["findings"][number];

/**
 * The date of a fact whose source gives a current state and no event date: the day it was read.
 * The clock is a parameter so tests get a known day.
 */
export function lookupDay(clock: () => Date): string {
  return clock().toISOString().slice(0, 10);
}
