import type { CaseMeasure } from "@/agents/comparison/measure";
import type { CompanyResearch } from "@/agents/research/research";
import { RiskAssessment } from "@/domain/entities";

import { assessmentJson, researchFactsJson, researchJson } from "./batipro";

// What the model comparison is fed in tests: a research recorded in the cache, and one measured
// case in each of its two states (answered, or failed and replaced by the seed).

const HAIKU = { provider: "anthropic", name: "claude-haiku-5-5", promptHash: "ab".repeat(32) };

/** The research of one company as the cache hands it back: two facts, no failed layer. */
export function companyResearch(siren: string, patch: Partial<CompanyResearch> = {}) {
  return {
    siren,
    mode: "cache" as const,
    queriedAt: "2026-11-28T09:30:00.000Z",
    facts: [
      {
        fact: `SIREN ${siren} is an active legal unit in the public register.`,
        sourceUrl: `https://recherche-entreprises.api.gouv.fr/search?q=${siren}`,
        date: "2026-11-28",
      },
      {
        fact: "Annual accounts filed for 2025.",
        sourceUrl: `https://www.bodacc.fr/annonce/detail-annonce/C/${siren}/1`,
        date: "2026-06-30",
      },
    ],
    failures: [],
    ...patch,
  };
}

/** A case the model answered: 10 000 tokens in, 800 out, 1 400 micro-USD on Haiku 5.5. */
export function answeredCase(caseKey: string, patch: Partial<CaseMeasure> = {}): CaseMeasure {
  return {
    caseKey,
    durationMs: 1500,
    steered: false,
    assessment: RiskAssessment.parse(assessmentJson),
    source: "live",
    model: HAIKU,
    usage: { inputTokens: 10_000, outputTokens: 800, costMicroUsd: 1400 },
    research: { ...researchJson, engine: "vane", mode: "cache" },
    researchFacts: researchFactsJson,
    ...patch,
  };
}

/** A call that was billed and gave nothing usable: the result carries the seed, not an answer. */
export function failedCase(caseKey: string, failure: string): CaseMeasure {
  return answeredCase(caseKey, {
    source: "seed-fallback",
    failure,
    assessment: RiskAssessment.parse({ ...assessmentJson, decision: "refuse", score: 7 }),
    usage: { inputTokens: 9000, outputTokens: 40, costMicroUsd: 920 },
  });
}
