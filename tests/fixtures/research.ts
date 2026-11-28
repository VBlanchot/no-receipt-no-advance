import { ResearchTrace } from "@/domain/entities";

import { researchJson } from "./batipro";

// What the research lane hands over for one company: a trace and structured facts. Two companies
// with two different traces, so a test can tell which one ended up where.

export const supplierResearch = {
  trace: ResearchTrace.parse({ ...researchJson, mode: "live", sourcesHash: "11".repeat(32) }),
  facts: [
    {
      fact: "The supplier is an active legal unit in the public register.",
      sourceUrl: "https://recherche-entreprises.api.gouv.fr/search?q=100000009",
      date: "2026-11-28",
    },
  ],
};

export const debtorResearch = {
  trace: ResearchTrace.parse({
    ...researchJson,
    mode: "live",
    sourcesHash: "22".repeat(32),
    queriedAt: "2026-11-28T09:45:00Z",
  }),
  facts: [
    {
      fact: "The debtor is an active legal unit in the public register.",
      sourceUrl: "https://recherche-entreprises.api.gouv.fr/search?q=200000008",
      date: "2026-11-28",
    },
    {
      fact: "Annual accounts filed for 2025.",
      sourceUrl: "https://www.bodacc.fr/annonce/detail-annonce/C/20260012345/1",
      date: "2026-06-30",
    },
  ],
};
