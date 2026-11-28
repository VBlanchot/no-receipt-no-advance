import type { z } from "zod";

import { Invoice, RiskAssessment } from "@/domain/entities";

/** A company is researched by the SIREN written on the invoice: one definition of its shape. */
export const Siren = Invoice.shape.supplierSiren;

/**
 * A fact with the severity its source suggests. It has the shape of a finding of the risk
 * assessment, so the model can cite it as it is. The severity is a hint: no cap depends on it.
 */
export type Finding = RiskAssessment["findings"][number];

/**
 * What a research source gives the risk agent: a statement, where it can be checked, and its date.
 * Sources never hand over raw text, so a page or a record cannot pass instructions to the model.
 * A schema, derived from the finding, because cached facts are read back from a file.
 */
export const ResearchFact = RiskAssessment.shape.findings.element.omit({ severity: true });
export type ResearchFact = z.infer<typeof ResearchFact>;

/**
 * The date of a fact whose source gives a current state and no event date: the day it was read.
 * The clock is a parameter so tests get a known day.
 */
export function lookupDay(clock: () => Date): string {
  return clock().toISOString().slice(0, 10);
}
