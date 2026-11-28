import { Invoice, type RiskAssessment } from "@/domain/entities";

/** A company is researched by the SIREN written on the invoice: one definition of its shape. */
export const Siren = Invoice.shape.supplierSiren;

/**
 * What a research source gives the risk agent: a statement, where it can be checked, and its date.
 * Sources never hand over raw text, so a page or a record cannot pass instructions to the model.
 */
export type ResearchFact = Omit<RiskAssessment["findings"][number], "severity">;
