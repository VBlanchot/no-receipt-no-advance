import { z } from "zod";

import { fetchJson, type SourceResult } from "@/agents/research/fetch-json";
import { type Finding, Siren } from "@/agents/research/types";

const RECORDS_URL =
  "https://bodacc-datadila.opendatasoft.com/api/explore/v2.1/catalog/datasets/annonces-commerciales/records";
/** The server refuses more. Newest first, so what is cut off is the oldest history. */
const MAX_RECORDS = "100";
/** The announcement families we ask for: collective proceedings, conciliation, striking-off, accounts. */
const FAMILIES = ["collective", "conciliation", "radiation", "dpc"] as const;
type Family = (typeof FAMILIES)[number];
/** A judgment's nature is free text: these words mark safeguard, receivership and liquidation. */
const INSOLVENCY = /sauvegarde|redressement|liquidation/i;

/**
 * Only the fields we use are declared, so Zod drops `commercant` and `listepersonnes`, which name
 * a person when the company is a sole proprietorship. A public page that is not a URL is treated
 * as missing rather than failing the whole reply.
 */
const Announcement = z.object({
  id: z.string().min(1),
  dateparution: z.iso.date(),
  typeavis: z.string(),
  familleavis: z.enum(FAMILIES),
  jugement: z.string().nullish(),
  depot: z.string().nullish(),
  url_complete: z.httpUrl().nullable().catch(null),
});
type Announcement = z.output<typeof Announcement>;

const Reply = z.object({ results: z.array(Announcement) });
const Judgment = z.object({ nature: z.string().min(1) });
const Filing = z.object({ dateCloture: z.iso.date(), typeDepot: z.string().min(1) });

/** What one announcement says, before it is tied to its company, source and date. */
type Reading = Pick<Finding, "fact" | "severity">;

/**
 * BODACC writes the details of an announcement as JSON text inside the JSON record. Text that
 * cannot be read is a value (null) the caller reports, never an exception.
 */
function readDetails<Schema extends z.ZodType>(
  text: string | null | undefined,
  schema: Schema,
): z.output<Schema> | null {
  try {
    return schema.parse(JSON.parse(text ?? ""));
  } catch {
    return null;
  }
}

/** Only the nature is kept: the rest of a judgment names the administrators it appoints. */
function judgmentReader(label: string, rate: (nature: string) => Finding["severity"]) {
  return ({ jugement }: Announcement): Reading | null => {
    const judgment = readDetails(jugement, Judgment);
    return judgment && { fact: `${label}, "${judgment.nature}"`, severity: rate(judgment.nature) };
  };
}

/** Low: a company that files its accounts is doing what the law asks. */
function readFiling({ depot }: Announcement): Reading | null {
  const filing = readDetails(depot, Filing);
  return (
    filing && {
      fact: `annual accounts filed for the financial year closed on ${filing.dateCloture} ("${filing.typeDepot}")`,
      severity: "low",
    }
  );
}

const READERS: Record<Family, (announcement: Announcement) => Reading | null> = {
  collective: judgmentReader("collective proceedings", (nature) =>
    INSOLVENCY.test(nature) ? "high" : "medium",
  ),
  conciliation: judgmentReader("conciliation procedure", () => "medium"),
  // The family is the signal: most radiation records carry no details at all.
  radiation: () => ({
    fact: "struck off the trade and companies register (radiation)",
    severity: "high",
  }),
  dpc: readFiling,
};

/**
 * A cancellation notice refers to an earlier announcement, but the shape of that reference was
 * never observed, so the cancelled announcement cannot be removed. The notice is reported instead.
 */
function read(announcement: Announcement): Reading | null {
  if (announcement.typeavis === "annulation") {
    return {
      fact: `cancellation notice (annulation) of an earlier "${announcement.familleavis}" announcement; it does not say which one, so a fact listed here may no longer stand`,
      severity: "low",
    };
  }
  return READERS[announcement.familleavis](announcement);
}

function recordsUrl(query: Record<string, string>): string {
  return `${RECORDS_URL}?${new URLSearchParams(query).toString()}`;
}

/** `registre` holds the SIREN both ways ("345086177" and "345 086 177"): we ask for both. */
function announcementsUrl(siren: string): string {
  const spaced = `${siren.slice(0, 3)} ${siren.slice(3, 6)} ${siren.slice(6)}`;
  const families = FAMILIES.map((family) => `"${family}"`).join(",");
  return recordsUrl({
    where: `(registre="${siren}" or registre="${spaced}") and familleavis in (${families})`,
    order_by: "dateparution desc",
    limit: MAX_RECORDS,
  });
}

/** An announcement whose details could not be read: a signal may be missing behind it. */
interface UnreadableAnnouncement {
  readonly id: string;
  readonly family: Family;
  readonly sourceUrl: string;
}

export interface LegalEvents {
  readonly findings: Finding[];
  readonly unreadable: UnreadableAnnouncement[];
}

/** Years of filings say nothing more than the last one: it tells how fresh the accounts are. */
function withLatestFilingOnly(announcements: Announcement[]): Announcement[] {
  const latest = announcements.find(({ familleavis }) => familleavis === "dpc");
  return announcements.filter((one) => one.familleavis !== "dpc" || one === latest);
}

/** The source is the public bodacc.fr page when the record gives one, else the API record. */
function toLegalEvents(siren: string, announcements: Announcement[]): LegalEvents {
  const events: LegalEvents = { findings: [], unreadable: [] };
  for (const announcement of withLatestFilingOnly(announcements)) {
    const { id, familleavis: family, dateparution: date } = announcement;
    const sourceUrl = announcement.url_complete ?? recordsUrl({ where: `id="${id}"` });
    const reading = read(announcement);
    if (reading === null) {
      events.unreadable.push({ id, family, sourceUrl });
    } else {
      const fact = `SIREN ${siren}: ${reading.fact}.`;
      events.findings.push({ fact, sourceUrl, date, severity: reading.severity });
    }
  }
  return events;
}

/**
 * Layer 2 of the research: what the official gazette published about the company. A debtor under
 * collective proceedings changes everything, and the register of layer 1 can still call it active.
 * The SIREN is checked first because it is written into the query. No announcement proves nothing:
 * BODACC only knows what was published there.
 */
export async function fetchLegalEvents(
  fetchImpl: typeof fetch,
  siren: string,
): Promise<SourceResult<LegalEvents>> {
  const reply = await fetchJson(fetchImpl, announcementsUrl(Siren.parse(siren)), Reply);
  if (!reply.ok) {
    return reply;
  }
  return { ok: true, value: toLegalEvents(siren, reply.value.results) };
}
