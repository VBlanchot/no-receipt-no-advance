/**
 * The "assess" port of the workflow, composed from the environment: the research on the two
 * companies of the invoice, then the risk agent, then the cost of the model calls of the case.
 *
 * Offline by default. With no provider and no opt-in, nothing here calls `fetch`: the research
 * is recalled from the cache and the frozen answer of the invoice is used, each labelled as what
 * it is ("cache", "seed").
 */
import { caseCost } from "@/agents/case-cost";
import { seedAssessmentFor } from "@/agents/demo-cases";
import { providerFromEnv } from "@/agents/providers/from-env";
import { recallCase } from "@/agents/research/recall";
import { type CaseResearch, researchCase } from "@/agents/research/research";
import type { ResearchCache } from "@/agents/research/research-cache";
import { assessRisk } from "@/agents/risk-agent";
import type { Env } from "@/infrastructure/config/env";
import type { AssessRisk } from "@/workflows/decision";

/** Where a decision made on less than what was asked is reported. A pino logger fits. */
interface Warnings {
  warn(fields: Record<string, unknown>, message: string): void;
}

export interface AssessWiring {
  readonly env: Env;
  /** The only way out of the process: to the model, and to the research sources when live. */
  readonly fetchImpl: typeof fetch;
  readonly now: () => Date;
  readonly cache: ResearchCache;
  readonly log: Warnings;
}

type Research = (supplierSiren: string, debtorSiren: string) => Promise<CaseResearch>;

/** RESEARCH_LIVE is the only switch that lets the research reach a network. */
function researchFrom({ env, fetchImpl, now, cache }: AssessWiring): Research {
  const deps = { fetchImpl, env, clock: now, cache };
  return env.RESEARCH_LIVE
    ? (supplier, debtor) => researchCase(deps, supplier, debtor)
    : (supplier, debtor) => recallCase(deps, supplier, debtor);
}

/**
 * The decision is still made when a source or the model fails, but never silently. Of a failed
 * layer only the name and the reason are logged: a SIREN may be a sole proprietor's (rule 4).
 */
function reportGaps(log: Warnings, research: CaseResearch, modelFailure?: string): void {
  if (research.failures.length > 0) {
    const layers = research.failures.map(({ layer, failure }) => `${layer}: ${failure.reason}`);
    log.warn({ layers }, "Some research layers gave nothing: the decision rests on the others.");
  }
  if (modelFailure !== undefined) {
    log.warn({ failure: modelFailure }, "The model gave no usable answer: the seed was used.");
  }
}

/**
 * The provider is chosen once, here, so a bad AI_PROVIDER or AI_MODEL stops the start instead of
 * the first case. The risk decision is the only model call of a case today; the counter is what
 * keeps the receipt's usage the sum of the calls when another step starts calling a model.
 */
export function assessFromEnv(wiring: AssessWiring): AssessRisk {
  const research = researchFrom(wiring);
  const provider = providerFromEnv(wiring.env, wiring.fetchImpl);
  return async ({ invoice, documentText }) => {
    const found = await research(invoice.supplierSiren, invoice.debtorSiren);
    const { assessment, source, model, usage, failure } = await assessRisk(
      { invoice, documentText, research: found },
      { provider, seedFor: seedAssessmentFor },
    );
    reportGaps(wiring.log, found, failure);
    return {
      assessment,
      source,
      model,
      usage: caseCost([{ step: "risk", model, usage }]).usage,
      research: found.trace,
    };
  };
}
