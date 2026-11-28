import { describe, expect, it } from "vitest";

import { recallCase } from "@/agents/research/recall";
import { memoryCache } from "@/agents/research/research-cache";
import { sourcesHash } from "@/agents/research/sources-hash";
import { ResearchTrace } from "@/domain/entities";

const LEON_GROSSE = "745420653";
const VINCI = "552037806";
const NOW = "2026-11-28T10:30:00.000Z";
const LAST_WEEK = "2026-11-21T08:00:00.000Z";
const YESTERDAY = "2026-11-27T16:00:00.000Z";

const fact = (siren: string, date: string) => ({
  fact: `SIREN ${siren}: an active legal unit in the public register.`,
  sourceUrl: `https://recherche-entreprises.api.gouv.fr/search?q=${siren}`,
  date,
});
const supplierFact = fact(LEON_GROSSE, "2026-11-21");
const debtorFact = fact(VINCI, "2026-11-27");

/** A process that may call nothing: it has a cache and a clock, and no fetch at all. */
async function offline(recorded: { siren: string; queriedAt: string }[]) {
  const cache = memoryCache();
  for (const { siren, queriedAt } of recorded) {
    const facts = [fact(siren, queriedAt.slice(0, 10))];
    await cache.write({ siren, queriedAt, facts, untrustedSummary: "A summary." });
  }
  return { cache, clock: () => new Date(NOW) };
}

describe("recallCase", () => {
  it("serves what an earlier research recorded, as cache, dated by the older of the two", async () => {
    const deps = await offline([
      { siren: LEON_GROSSE, queriedAt: LAST_WEEK },
      { siren: VINCI, queriedAt: YESTERDAY },
    ]);

    const research = await recallCase(deps, LEON_GROSSE, VINCI);

    expect(research).toEqual({
      trace: {
        engine: "vane",
        mode: "cache",
        sourcesHash: sourcesHash([supplierFact, debtorFact]),
        queriedAt: LAST_WEEK,
      },
      facts: [supplierFact, debtorFact],
      failures: [],
    });
  });

  it("keeps a research older than a day: nothing fresher can be asked, and its date says so", async () => {
    const deps = await offline([
      { siren: LEON_GROSSE, queriedAt: LAST_WEEK },
      { siren: VINCI, queriedAt: LAST_WEEK },
    ]);

    const { trace, facts } = await recallCase(deps, LEON_GROSSE, VINCI);

    expect(facts).toHaveLength(2);
    expect(trace.queriedAt).toBe(LAST_WEEK);
  });

  it("has no fact about companies never researched, and commits to an empty list of sources", async () => {
    const research = await recallCase(await offline([]), LEON_GROSSE, VINCI);

    expect(research.facts).toEqual([]);
    expect(ResearchTrace.parse(research.trace)).toEqual({
      engine: "vane",
      mode: "cache",
      sourcesHash: sourcesHash([]),
      queriedAt: NOW,
    });
  });

  it("gives the facts of the one company it knows", async () => {
    const deps = await offline([{ siren: VINCI, queriedAt: YESTERDAY }]);

    const { trace, facts } = await recallCase(deps, LEON_GROSSE, VINCI);

    expect(facts).toEqual([debtorFact]);
    expect(trace).toMatchObject({ mode: "cache", queriedAt: YESTERDAY });
  });

  it("refuses a SIREN that is not nine digits before it reaches the cache", async () => {
    const deps = await offline([]);

    await expect(recallCase(deps, "../../etc", VINCI)).rejects.toThrow();
  });
});
