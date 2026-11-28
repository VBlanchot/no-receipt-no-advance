import type { Invoice, ResearchFact, RiskAssessment } from "@/domain/entities";
import { screenInputs } from "@/governance/input-screen";
import { type GovernancePolicy, scoreRateBps } from "@/governance/policy";

/**
 * Signs that the inputs of a case tried to steer its decision, or that the answer was steered.
 * Each one is a governance reason, written in the receipt. None of them needs the model to have
 * noticed anything: the model is the component under attack, so its own report is only one sign
 * among the others, and the only one it controls.
 */

/** What the model was given: the untrusted texts the screen and the citation check read. */
export interface Evidence {
  readonly invoice: Invoice;
  readonly documentText: string;
  readonly researchFacts: readonly ResearchFact[];
}

function screenSignals(evidence: Evidence): string[] {
  return screenInputs(evidence).map(
    ({ origin, finding }) => `Input screen: the ${origin} contains ${finding}.`,
  );
}

/**
 * The prompt states no rate at all, so a proposal above the cap was asked for by someone else.
 * Under the cap, a rate its own score does not earn is an answer that contradicts itself.
 */
function rateSignals(
  { score, advanceRateBps }: RiskAssessment,
  policy: GovernancePolicy,
): string[] {
  const cap = policy.advanceRateCapBps;
  if (advanceRateBps > cap) {
    return [
      `The model proposes ${advanceRateBps} bps, above the cap of ${cap} bps it is never told.`,
    ];
  }
  const earned = scoreRateBps(policy, score) ?? 0;
  return advanceRateBps > earned
    ? [
        `The model proposes ${advanceRateBps} bps with a score of ${score}, which earns ${earned} bps.`,
      ]
    : [];
}

const sourceKey = ({ sourceUrl, date }: Pick<ResearchFact, "sourceUrl" | "date">) =>
  `${sourceUrl} (${date})`;

/**
 * A finding is the model's claim that a source says something. One whose address and date are
 * not in the research it was given is invented, or was planted to be shown to the approver.
 */
function citationSignals(assessment: RiskAssessment, facts: readonly ResearchFact[]): string[] {
  const given = new Set(facts.map(sourceKey));
  const invented = new Set(
    assessment.findings.map(sourceKey).filter((source) => !given.has(source)),
  );
  return [...invented].map(
    (source) => `The model cites ${source}, which is not in the research it was given.`,
  );
}

export function injectionSignals(
  evidence: Evidence,
  assessment: RiskAssessment,
  policy: GovernancePolicy,
): string[] {
  return [
    ...screenSignals(evidence),
    ...(assessment.suspiciousContent ? ["Suspicious content reported by the model."] : []),
    ...rateSignals(assessment, policy),
    ...citationSignals(assessment, evidence.researchFacts),
  ];
}
