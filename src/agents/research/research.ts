import { fetchLegalEvents } from "@/agents/research/bodacc";
import {
  type CompanyIdentity,
  identityFacts,
  lookupCompany,
  subjectOf,
} from "@/agents/research/company-registry";
import type { ResearchCache } from "@/agents/research/research-cache";
import { sourcesHash } from "@/agents/research/sources-hash";
import { lookupDay, type ResearchFact, Siren } from "@/agents/research/types";
import { searchWeb, type VaneClient, type VaneFailure } from "@/agents/research/vane-client";
import type { ResearchTrace } from "@/domain/entities";

const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
/** What a financier wants to know about a French company, in the language of its press. */
const WEB_TOPICS = "procédures collectives, litiges, retards de paiement, presse";

/** The web client's dependencies (fetch, configuration, clock) plus where researches are kept. */
export interface ResearchDeps extends VaneClient {
  readonly cache: ResearchCache;
}

/** A layer that gave nothing, and why. `not-found`: the register does not know the SIREN. */
interface LayerFailure {
  readonly siren: string;
  readonly layer: "identity" | "legal-events" | "web";
  readonly failure: VaneFailure | { readonly reason: "not-found" };
}

export interface CompanyResearch {
  readonly siren: string;
  readonly mode: ResearchTrace["mode"];
  /** When the sources were asked: earlier than now when the research comes from the cache. */
  readonly queriedAt: string;
  readonly facts: ResearchFact[];
  /** Free text written by the model from web pages: shown to a human, never read by code. */
  readonly untrustedSummary: string | null;
  readonly failures: LayerFailure[];
}

export interface CaseResearch {
  readonly trace: ResearchTrace;
  readonly facts: ResearchFact[];
  readonly failures: LayerFailure[];
}

type LayerOutcome = Pick<CompanyResearch, "facts" | "failures">;

function failedLayer(
  siren: string,
  layer: LayerFailure["layer"],
  failure: LayerFailure["failure"],
): LayerOutcome {
  return { facts: [], failures: [{ siren, layer, failure }] };
}

/** Layer 1. The identity is handed on: only it can say that a company may be searched by name. */
async function identityLayer(
  deps: ResearchDeps,
  siren: string,
): Promise<LayerOutcome & { readonly identity: CompanyIdentity | null }> {
  const found = await lookupCompany(deps.fetchImpl, siren);
  if (!found.ok) {
    return { ...failedLayer(siren, "identity", found.failure), identity: null };
  }
  if (found.value === null) {
    return { ...failedLayer(siren, "identity", { reason: "not-found" }), identity: null };
  }
  return { facts: identityFacts(found.value, deps.clock), failures: [], identity: found.value };
}

/**
 * Layer 2. The severity hint of a finding is left out: the risk agent rates what it reads. An
 * announcement that could not be read is still told, because a signal may be missing behind it.
 */
async function legalLayer(deps: ResearchDeps, siren: string): Promise<LayerOutcome> {
  const events = await fetchLegalEvents(deps.fetchImpl, siren);
  if (!events.ok) {
    return failedLayer(siren, "legal-events", events.failure);
  }
  const subject = subjectOf({ siren, name: null });
  const today = lookupDay(deps.clock);
  const published = events.value.findings.map(({ fact, sourceUrl, date }) => ({
    fact,
    sourceUrl,
    date,
  }));
  const unread = events.value.unreadable.map(({ family, sourceUrl }) => ({
    fact: `${subject}: a "${family}" announcement was published, but its details could not be read.`,
    sourceUrl,
    date: today,
  }));
  return { facts: [...published, ...unread], failures: [] };
}

/**
 * Layer 3, for legal entities only and by their name. A sole proprietorship carries the name of a
 * person, and the register gives us no name for it: no name, no web search. The same holds when the
 * register did not answer, since nothing then says that the company is not a person.
 */
async function webLayer(
  deps: ResearchDeps,
  identity: CompanyIdentity | null,
): Promise<LayerOutcome & Pick<CompanyResearch, "untrustedSummary">> {
  if (identity === null || identity.name === null) {
    return { facts: [], failures: [], untrustedSummary: null };
  }
  const subject = subjectOf(identity);
  const web = await searchWeb(deps, { subject, query: `${subject}: ${WEB_TOPICS}` });
  if (!web.ok) {
    return { ...failedLayer(identity.siren, "web", web.failure), untrustedSummary: null };
  }
  return { ...web.value, failures: [] };
}

/**
 * Each layer fails on its own: the official layers are enough to decide, so a source that is down
 * is recorded and the others still answer.
 */
async function researchLive(deps: ResearchDeps, siren: string): Promise<CompanyResearch> {
  const queriedAt = deps.clock().toISOString();
  const [identity, legal] = await Promise.all([
    identityLayer(deps, siren),
    legalLayer(deps, siren),
  ]);
  const web = await webLayer(deps, identity.identity);
  const layers = [identity, legal, web];
  return {
    siren,
    mode: "live",
    queriedAt,
    facts: layers.flatMap(({ facts }) => facts),
    untrustedSummary: web.untrustedSummary,
    failures: layers.flatMap(({ failures }) => failures),
  };
}

/**
 * What the register, the gazette and the web say about one company, kept for 24 hours. Only a
 * complete research is kept: one with a failed layer is not cached, so the next call asks that
 * layer again instead of serving a hole for a day. The SIREN is checked first, because it is
 * written in URLs and in a file name.
 */
export async function researchCompany(deps: ResearchDeps, siren: string): Promise<CompanyResearch> {
  const cached = await deps.cache.read(Siren.parse(siren));
  if (cached !== null && deps.clock().getTime() - Date.parse(cached.queriedAt) < CACHE_TTL_MS) {
    return { ...cached, mode: "cache", failures: [] };
  }
  const live = await researchLive(deps, siren);
  if (live.failures.length === 0) {
    const { queriedAt, facts, untrustedSummary } = live;
    await deps.cache.write({ siren, queriedAt, facts, untrustedSummary });
  }
  return live;
}

/**
 * A receipt has room for one research trace, and a case has two companies. The trace says "cache"
 * only when nothing was asked live, and carries the date of the older of the two researches, so
 * that a research taken from the cache never looks fresher than it is.
 */
export function caseResearchOf(supplier: CompanyResearch, debtor: CompanyResearch): CaseResearch {
  const companies = [supplier, debtor];
  const facts = companies.flatMap((company) => company.facts);
  const older = Date.parse(supplier.queriedAt) <= Date.parse(debtor.queriedAt) ? supplier : debtor;
  return {
    trace: {
      engine: "vane",
      mode: companies.every(({ mode }) => mode === "cache") ? "cache" : "live",
      sourcesHash: sourcesHash(facts),
      queriedAt: older.queriedAt,
    },
    facts,
    failures: companies.flatMap((company) => company.failures),
  };
}

/**
 * The research of one financing case. The supplier is researched before the debtor, not at the
 * same time: Vane serves one search at a time.
 */
export async function researchCase(
  deps: ResearchDeps,
  supplierSiren: string,
  debtorSiren: string,
): Promise<CaseResearch> {
  const supplier = await researchCompany(deps, supplierSiren);
  return caseResearchOf(supplier, await researchCompany(deps, debtorSiren));
}
