import type {
  CaseInputs,
  CurrentReceipt,
  DecisionReceipt,
  FinancingCase,
  Invoice,
  ResearchFact,
  ResearchTrace,
  RiskAssessment,
} from "@/domain/entities";
import type { DecisionSource } from "@/domain/enums";
import { buildReceipt, hashInputs, sha256Hex } from "@/financing-ledger/receipt";
import { decideAdvance } from "@/governance/advance";
import { type GovernancePolicy, policyHash } from "@/governance/policy";

/** What the risk agent hands back: its proposal, and the trace of how it was made. */
export interface RiskOpinion {
  readonly assessment: RiskAssessment;
  readonly source: DecisionSource;
  readonly model: Omit<DecisionReceipt["model"], "policyHash">;
  readonly usage: DecisionReceipt["usage"];
  readonly research: ResearchTrace;
  /** The facts the model read: governance screens them, and checks what the model cites. */
  readonly researchFacts: readonly ResearchFact[];
}

/** The port the AI lane implements. The workflow never knows which model answered, or how. */
export type AssessRisk = (input: {
  invoice: Invoice;
  documentText: string;
}) => Promise<RiskOpinion>;

/**
 * A case as the workflow stores it: it never exists without its decision, its inputs and the
 * proposal that decision ruled on.
 */
export type DecidedCase = FinancingCase & {
  readonly receipt: CurrentReceipt;
  readonly inputs: CaseInputs;
  readonly proposal: RiskAssessment;
};

/**
 * The inputHash of every receipt of a case. The inputs are kept off chain with the case, so the
 * hash can be rebuilt from a stored case with this function, not with a copy; /verify does not
 * recompute it. The amount is hashed as a decimal string, as everywhere: JCS cannot carry a bigint.
 */
export function hashCaseInputs(invoice: Invoice, inputs: CaseInputs): string {
  const { salt, ...hashed } = inputs;
  return hashInputs(
    { invoice: { ...invoice, amount: invoice.amount.toString() }, ...hashed },
    salt,
  );
}

interface Opening {
  readonly id: string;
  readonly invoice: Invoice;
  readonly documentText: string;
  readonly opinion: RiskOpinion;
  readonly policy: GovernancePolicy;
  readonly clientRef: string;
  readonly salt: string;
  readonly timestamp: string;
}

/**
 * The model proposes, governance decides, and the receipt records what governance decided: the
 * decision and the amount are its own. The model's sentences and governance's reasons are kept
 * apart, the former as claims, and the score is kept as the model gave it. The model fields are picked one
 * by one because the receipt schema is strict: a field added by the AI lane must not make a
 * decision fail.
 */
export function openCase(opening: Opening): DecidedCase {
  const { id, invoice, opinion, policy } = opening;
  const { documentText } = opening;
  const evidence = { invoice, documentText, researchFacts: opinion.researchFacts };
  const outcome = decideAdvance(evidence, opinion.assessment, policy);
  const inputs: CaseInputs = {
    documentHash: sha256Hex(documentText),
    research: opinion.research,
    salt: opening.salt,
  };
  const { provider, name, promptHash } = opinion.model;
  const receipt = buildReceipt(
    {
      caseId: id,
      timestamp: opening.timestamp,
      clientRef: opening.clientRef,
      inputHash: hashCaseInputs(invoice, inputs),
      model: { provider, name, promptHash, policyHash: policyHash(policy) },
      source: opinion.source,
      usage: opinion.usage,
      output: {
        decision: outcome.decision,
        score: opinion.assessment.score,
        advanceSompi: outcome.advanceSompi.toString(),
        supplierAddress: invoice.supplierAddress,
        modelReasons: opinion.assessment.reasons,
        governanceReasons: outcome.reasons,
      },
    },
    null,
  );
  return {
    id,
    invoice,
    status: outcome.status,
    receipt,
    previousReceipts: [],
    inputs,
    proposal: opinion.assessment,
    txids: {},
  };
}

const HUMAN_VERDICTS = {
  approve: { status: "APPROVED", decision: "grant", word: "Approved" },
  reject: { status: "REFUSED", decision: "refuse", word: "Rejected" },
} as const;

export type HumanVerdict = keyof typeof HUMAN_VERDICTS;

interface HumanDecision {
  readonly verdict: HumanVerdict;
  /** The approver is a person: an HMAC reference, never a name (rule 4). */
  readonly approverRef: string;
  readonly timestamp: string;
}

/** The model was not asked again, so a human decision bills no token. */
const NO_USAGE = { inputTokens: 0, outputTokens: 0, costMicroUsd: 0 };

/**
 * A human decides on the same inputs and the same model proposal, so the new receipt keeps them.
 * It is a new receipt, chained to the previous one, because a receipt is never edited: the chain
 * then shows what governance held back, who released or stopped it, and when.
 */
export function decideByHuman(pending: DecidedCase, human: HumanDecision): DecidedCase {
  const { status, decision, word } = HUMAN_VERDICTS[human.verdict];
  const { caseId, clientRef, inputHash, model, source, output } = pending.receipt;
  const receipt = buildReceipt(
    {
      caseId,
      clientRef,
      inputHash,
      model,
      source,
      timestamp: human.timestamp,
      usage: NO_USAGE,
      output: {
        ...output,
        decision,
        advanceSompi: decision === "grant" ? output.advanceSompi : "0",
        governanceReasons: [
          ...output.governanceReasons,
          `${word} by a human approver, ${human.approverRef}.`,
        ],
      },
    },
    pending.receipt,
  );
  return {
    ...pending,
    status,
    receipt,
    previousReceipts: [...pending.previousReceipts, pending.receipt],
  };
}
