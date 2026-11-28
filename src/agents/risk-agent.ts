import { RISK_PROMPT_V1 } from "@/agents/prompts/risk.v1";
import type { ProviderAdapter } from "@/agents/providers/provider";
import { reason } from "@/agents/reason";
import { type Invoice, type ResearchTrace, RiskAssessment } from "@/domain/entities";
import type { DecisionSource } from "@/domain/enums";
import { canonicalJson, sha256Hex } from "@/financing-ledger/receipt";

/**
 * The risk agent: one model call that turns an invoice, its document and the research on both
 * companies into a proposal. It decides nothing: governance caps the rate afterwards, so the
 * model's answer is returned exactly as the schema accepted it.
 */

/** What the research lane hands over for one company. Typed by its shape: no client is needed. */
interface CompanyResearch {
  readonly trace: ResearchTrace;
  readonly facts: readonly { fact: string; sourceUrl: string; date: string }[];
}

interface CaseResearch {
  readonly supplier: CompanyResearch;
  readonly debtor: CompanyResearch;
}

interface RiskInput {
  readonly invoice: Invoice;
  readonly documentText: string;
  readonly research: CaseResearch;
}

interface RiskDeps {
  /** Null when no model is configured: the frozen answer is used and shown as "seed". */
  readonly provider: ProviderAdapter | null;
  /** The frozen answer for an invoice, used when no model can answer. */
  readonly seedFor: (invoice: Invoice) => RiskAssessment;
}

/** Everything the workflow writes in the receipt about this decision. */
interface RiskResult {
  readonly assessment: RiskAssessment;
  readonly source: DecisionSource;
  readonly model: { provider: string; name: string; promptHash: string };
  readonly usage: { inputTokens: number; outputTokens: number; costMicroUsd: number };
  readonly research: ResearchTrace;
  /** Why the frozen answer replaced the model's: present only when source is "seed-fallback". */
  readonly failure?: string;
}

/** Hashed once: the prompt is a constant, and so is the hash every receipt of this version holds. */
const PROMPT_HASH = sha256Hex(RISK_PROMPT_V1);

/** Only the three fields of a fact: whatever else the research holds stays on our side. */
function citedFacts(company: CompanyResearch) {
  return company.facts.map(({ fact, sourceUrl, date }) => ({ fact, sourceUrl, date }));
}

/**
 * The user message is data and nothing else: one JSON document on one line. Untrusted text (the
 * invoice document, the web facts) sits inside JSON strings, where quotes and line feeds are
 * escaped, so it cannot close its field or start a section that would look like ours. Every
 * instruction is in the system prompt.
 */
function userMessage({ invoice, documentText, research }: RiskInput): string {
  return canonicalJson({
    // JSON cannot carry a bigint: the amount travels as a decimal string, as in a receipt.
    invoice: { ...invoice, amount: invoice.amount.toString() },
    documentText,
    research: { supplier: citedFacts(research.supplier), debtor: citedFacts(research.debtor) },
  });
}

/**
 * A receipt has room for one research trace, and a case has two companies. The merged trace
 * never claims more than its weakest part: "live" only if both are, and dated by the older one.
 * Its sourcesHash is the hash of the two hashes, supplier first, so both lists stay pinned and
 * anyone holding the two traces can recompute it.
 */
function caseTrace({ supplier, debtor }: CaseResearch): ResearchTrace {
  const traces = [supplier.trace, debtor.trace];
  const supplierIsOlder =
    Date.parse(supplier.trace.queriedAt) <= Date.parse(debtor.trace.queriedAt);
  return {
    engine: supplier.trace.engine,
    mode: traces.every((trace) => trace.mode === "live") ? "live" : "cache",
    sourcesHash: sha256Hex(canonicalJson(traces.map((trace) => trace.sourcesHash))),
    queriedAt: (supplierIsOlder ? supplier : debtor).trace.queriedAt,
  };
}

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
    research: caseTrace(input.research),
  };
}
