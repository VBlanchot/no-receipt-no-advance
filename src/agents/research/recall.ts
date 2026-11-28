import {
  type CaseResearch,
  caseResearchOf,
  type CompanyResearch,
  type ResearchDeps,
} from "@/agents/research/research";
import { Siren } from "@/agents/research/types";

/** Offline there is a cache and a clock, and nothing to call. */
type RecallDeps = Pick<ResearchDeps, "cache" | "clock">;

/**
 * What the cache holds about a company, whatever its age: the 24 hours of research.ts decide when
 * to ask the sources again, and here nothing can be asked. The research keeps its own date, so an
 * old one never looks fresh.
 *
 * A company the cache does not know has no fact, and its research says so with what a trace can
 * hold: "cache", because nothing was asked live, and the instant the cache was read, because no
 * source was ever queried. The case then commits to the hash of the sources it really has, the
 * hash of an empty list when it has none, which anyone can recompute.
 */
async function recallCompany(
  { cache, clock }: RecallDeps,
  siren: string,
): Promise<CompanyResearch> {
  const recorded = (await cache.read(Siren.parse(siren))) ?? {
    siren,
    queriedAt: clock().toISOString(),
    facts: [],
    untrustedSummary: null,
  };
  return { ...recorded, mode: "cache", failures: [] };
}

/**
 * The research of a case for a process that must stay offline: the default of the application,
 * so that a demo, a test and a first start reach no network. Never "live", whatever it finds.
 */
export async function recallCase(
  deps: RecallDeps,
  supplierSiren: string,
  debtorSiren: string,
): Promise<CaseResearch> {
  const supplier = await recallCompany(deps, supplierSiren);
  return caseResearchOf(supplier, await recallCompany(deps, debtorSiren));
}
