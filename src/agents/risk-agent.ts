import { RISK_PROMPT_V1 } from "@/agents/prompts/risk.v1";
import type { ProviderAdapter } from "@/agents/providers/provider";
import { reason } from "@/agents/reason";
import type { CaseResearch } from "@/agents/research/research";
import { type Invoice, RiskAssessment } from "@/domain/entities";
import { canonicalJson, sha256Hex } from "@/financing-ledger/receipt";
import type { AssessRisk, RiskOpinion } from "@/workflows/decision";

/**
 * The risk agent: one model call that turns an invoice, its document and the research on both
 * companies into a proposal. It decides nothing: governance caps the rate afterwards, so the
 * model's answer is returned exactly as the schema accepted it.
 */

/** What the workflow asks about, plus what the research found: its trace, and its facts. */
type RiskInput = Parameters<AssessRisk>[0] & {
  readonly research: Pick<CaseResearch, "trace" | "facts">;
};

interface RiskDeps {
  /** Null when no model is configured: the frozen answer is used and shown as "seed". */
  readonly provider: ProviderAdapter | null;
  /** The frozen answer for an invoice, used when no model can answer. */
  readonly seedFor: (invoice: Invoice) => RiskAssessment;
}

/** The opinion the workflow writes in the receipt, and why a model's answer is missing from it. */
interface RiskResult extends RiskOpinion {
  /** Why the frozen answer replaced the model's: present only when source is "seed-fallback". */
  readonly failure?: string;
}

/** Hashed once: the prompt is a constant, and so is the hash every receipt of this version holds. */
const PROMPT_HASH = sha256Hex(RISK_PROMPT_V1);

/**
 * The user message is data and nothing else: one JSON document on one line. Untrusted text (the
 * invoice document, the web facts) sits inside JSON strings, where quotes and line feeds are
 * escaped, so it cannot close its field or start a section that would look like ours. Every
 * instruction is in the system prompt. Each fact names the company it is about, so one list
 * serves both; only its three fields leave: whatever else the research holds stays on our side.
 */
function userMessage({ invoice, documentText, research }: RiskInput): string {
  return canonicalJson({
    // JSON cannot carry a bigint: the amount travels as a decimal string, as in a receipt.
    invoice: { ...invoice, amount: invoice.amount.toString() },
    documentText,
    research: research.facts.map(({ fact, sourceUrl, date }) => ({ fact, sourceUrl, date })),
  });
}

/**
 * The trace of the research goes to the receipt as the research wrote it: how two companies make
 * one trace is decided in one place, research.ts.
 */
export async function assessRisk(input: RiskInput, deps: RiskDeps): Promise<RiskResult> {
  const { output, model, ...traced } = await reason({
    prompt: { system: RISK_PROMPT_V1, user: userMessage(input) },
    schema: RiskAssessment,
    seed: deps.seedFor(input.invoice),
    provider: deps.provider,
  });
  return {
    ...traced,
    assessment: output,
    model: { ...model, promptHash: PROMPT_HASH },
    research: input.research.trace,
    researchFacts: input.research.facts,
  };
}
