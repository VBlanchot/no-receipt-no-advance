import { z } from "zod";

import { fetchJson, type SourceResult } from "@/agents/research/fetch-json";
import { lookupDay, Siren } from "@/agents/research/types";
import type { ResearchFact } from "@/domain/entities";

const SEARCH_URL = "https://recherche-entreprises.api.gouv.fr/search";
/** INSEE legal category "Entrepreneur individuel": the only one that names a natural person. */
const SOLE_PROPRIETORSHIP = "1000";

/** INSEE workforce bracket codes (tranche d'effectif salarié), in words for the risk agent. */
const WORKFORCE = new Map([
  ["NN", "none (non-employer unit)"],
  ["00", "no employee at year end"],
  ["01", "1 or 2 employees"],
  ["02", "3 to 5 employees"],
  ["03", "6 to 9 employees"],
  ["11", "10 to 19 employees"],
  ["12", "20 to 49 employees"],
  ["21", "50 to 99 employees"],
  ["22", "100 to 199 employees"],
  ["31", "200 to 249 employees"],
  ["32", "250 to 499 employees"],
  ["41", "500 to 999 employees"],
  ["42", "1,000 to 1,999 employees"],
  ["51", "2,000 to 4,999 employees"],
  ["52", "5,000 to 9,999 employees"],
  ["53", "10,000 employees and more"],
]);

export interface CompanyIdentity {
  readonly siren: string;
  /** Null for a sole proprietorship: such a company carries the name of a person (rule 4). */
  readonly name: string | null;
  readonly nafCode: string | null;
  readonly workforceBracket: string | null;
  readonly headOfficeCity: string | null;
  readonly legalCategory: string;
  readonly isSoleProprietorship: boolean;
  readonly active: boolean;
}

/**
 * Only the fields we use are declared, so Zod drops every other one at the boundary. `nom_complet`
 * is left out on purpose: for a sole proprietorship it is the person's name. The legal category is
 * mandatory, because without it a person could not be told from a legal entity.
 */
const RegistryRecord = z.object({
  siren: Siren,
  nom_raison_sociale: z.string().nullable(),
  activite_principale: z.string().nullable(),
  tranche_effectif_salarie: z.string().nullable(),
  nature_juridique: z.string(),
  etat_administratif: z.enum(["A", "C"]),
  siege: z.object({ libelle_commune: z.string().nullable() }),
  complements: z.object({ est_entrepreneur_individuel: z.boolean().nullish() }),
});

/** Either sign is enough: that the two always agree was seen on one record only. */
function toIdentity(record: z.output<typeof RegistryRecord>): CompanyIdentity {
  const isSoleProprietorship =
    record.nature_juridique === SOLE_PROPRIETORSHIP ||
    record.complements.est_entrepreneur_individuel === true;
  return {
    siren: record.siren,
    name: isSoleProprietorship ? null : record.nom_raison_sociale,
    nafCode: record.activite_principale,
    workforceBracket: record.tranche_effectif_salarie,
    headOfficeCity: record.siege.libelle_commune,
    legalCategory: record.nature_juridique,
    isSoleProprietorship,
    active: record.etat_administratif === "A",
  };
}

const SearchReply = z.object({ results: z.array(RegistryRecord.transform(toIdentity)) });

/** `minimal` with these two blocks keeps the officers' names out of our process. */
function registryUrl(siren: string): string {
  return `${SEARCH_URL}?q=${siren}&minimal=true&include=siege,complements&page=1&per_page=1`;
}

/**
 * Layer 1 of the research: does the company exist, and what is it. An unknown SIREN is a 200 with
 * no result, so "not found" is the value null and not a failure. The SIREN is checked before it
 * is written in a URL, and the result is matched against it: `q` is also a free-text search.
 */
export async function lookupCompany(
  fetchImpl: typeof fetch,
  siren: string,
): Promise<SourceResult<CompanyIdentity | null>> {
  const reply = await fetchJson(fetchImpl, registryUrl(Siren.parse(siren)), SearchReply);
  if (!reply.ok) {
    return reply;
  }
  return { ok: true, value: reply.value.results.find((found) => found.siren === siren) ?? null };
}

function known(value: string | null | undefined, say: (value: string) => string): string[] {
  return value ? [say(value)] : [];
}

function statements(identity: CompanyIdentity): string[] {
  const person = identity.isSoleProprietorship ? ", a sole proprietorship" : "";
  return [
    `administrative status ${identity.active ? "active" : "ceased"}`,
    `legal category ${identity.legalCategory} (INSEE code)${person}`,
    ...known(identity.nafCode, (code) => `main activity ${code} (NAF code)`),
    ...known(WORKFORCE.get(identity.workforceBracket ?? ""), (size) => `workforce ${size}`),
    ...known(identity.headOfficeCity, (city) => `head office in ${city}`),
  ];
}

/** How a fact names its company. A company without a name here is named by its SIREN alone. */
export function subjectOf({ siren, name }: Pick<CompanyIdentity, "siren" | "name">): string {
  return name === null ? `SIREN ${siren}` : `${name} (SIREN ${siren})`;
}

/**
 * Every fact names its company, because the risk agent reads the supplier's and the debtor's facts
 * together. The date is the day of the lookup: the register gives a current state, not an event.
 */
export function identityFacts(identity: CompanyIdentity, clock: () => Date): ResearchFact[] {
  const subject = subjectOf(identity);
  const source = { sourceUrl: registryUrl(identity.siren), date: lookupDay(clock) };
  return statements(identity).map((statement) => ({
    fact: `${subject}: ${statement}.`,
    ...source,
  }));
}
