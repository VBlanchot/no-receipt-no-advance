import { DEMO_CASES } from "@/agents/demo-cases";
import { caseResearchOf, type CompanyResearch } from "@/agents/research/research";
import type { assessRisk } from "@/agents/risk-agent";
import { Invoice } from "@/domain/entities";

/**
 * What every compared model is asked: the five demo cases, each with the research of its two
 * companies. The inputs are prepared once and shared, so two models never differ by what they
 * were given.
 */

type Research = (siren: string) => Promise<CompanyResearch>;

export interface CaseInput {
  readonly key: string;
  readonly input: Parameters<typeof assessRisk>[0];
}

interface ComparisonInputs {
  readonly cases: CaseInput[];
  /** The researches behind the cases, in the order they were made: the report shows them. */
  readonly companies: CompanyResearch[];
}

export async function comparisonInputs(researchCompany: Research): Promise<ComparisonInputs> {
  // Four of the five cases share the same two companies: each one is researched once.
  const companies = new Map<string, CompanyResearch>();
  const researched = async (siren: string) => {
    const company = companies.get(siren) ?? (await researchCompany(siren));
    companies.set(siren, company);
    return company;
  };
  const cases: CaseInput[] = [];
  for (const { key, invoice, documentText } of DEMO_CASES) {
    // One company after the other, never both at once: the web research serves one search at a time.
    const supplier = await researched(invoice.supplierSiren);
    const debtor = await researched(invoice.debtorSiren);
    const research = caseResearchOf(supplier, debtor);
    const input = { invoice: Invoice.parse(invoice), documentText, research };
    cases.push({ key, input });
  }
  return { cases, companies: [...companies.values()] };
}
