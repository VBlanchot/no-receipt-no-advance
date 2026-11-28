import type { CaseResearch } from "@/agents/research/research";
import { ResearchTrace } from "@/domain/entities";

import { researchJson } from "./batipro";

// What the research lane hands over for one case: one trace, and the structured facts found about
// the supplier, then about the debtor.
export const caseResearch: Pick<CaseResearch, "trace" | "facts"> = {
  trace: ResearchTrace.parse({ ...researchJson, mode: "live", sourcesHash: "11".repeat(32) }),
  facts: [
    {
      fact: "SIREN 100000009: an active legal unit in the public register.",
      sourceUrl: "https://recherche-entreprises.api.gouv.fr/search?q=100000009",
      date: "2026-11-28",
    },
    {
      fact: "SIREN 200000008: an active legal unit in the public register.",
      sourceUrl: "https://recherche-entreprises.api.gouv.fr/search?q=200000008",
      date: "2026-11-28",
    },
    {
      fact: "SIREN 200000008: annual accounts filed for 2025.",
      sourceUrl: "https://www.bodacc.fr/annonce/detail-annonce/C/20260012345/1",
      date: "2026-06-30",
    },
  ],
};
