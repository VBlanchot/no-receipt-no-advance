import { describe, expect, it } from "vitest";

import { researchCase, researchCompany } from "@/agents/research/research";
import { memoryCache } from "@/agents/research/research-cache";
import { sourcesHash } from "@/agents/research/sources-hash";
import { ResearchTrace } from "@/domain/entities";

import {
  bodaccReply,
  camaieuReply,
  emptyReply,
  liquidation,
} from "../../../fixtures/research/bodacc";
import { fakeServer, json, type SeenRequest } from "../../../fixtures/research/fake-server";
import {
  leonGrosse,
  PERSON_NAME,
  registryReply,
  soleProprietorship,
} from "../../../fixtures/research/recherche-entreprises";
import {
  pressSource,
  PROVIDERS_URL,
  providersReply,
  providersWithoutHaiku,
  SEARCH_URL,
  searchReply,
  SUMMARY,
  vaneEnv,
  VANE_URL,
} from "../../../fixtures/research/vane";

const REGISTRY = "https://recherche-entreprises.api.gouv.fr/search";
const BODACC = "https://bodacc-datadila.opendatasoft.com/";
const LEON_GROSSE = "745420653";
const CAMAIEU = "345086177";
const PERSON = soleProprietorship.siren;
const T0 = "2026-11-28T10:30:00.000Z";
const HOUR = 60 * 60 * 1000;

const camaieuInternational = {
  ...leonGrosse,
  siren: CAMAIEU,
  nom_complet: "CAMAIEU INTERNATIONAL",
  nom_raison_sociale: "CAMAIEU INTERNATIONAL",
};
const register = [leonGrosse, camaieuInternational, soleProprietorship];

type Routes = Parameters<typeof fakeServer>[0];

/**
 * The three sources as the demo sees them, a clock the test moves, and an empty cache. A route can
 * be replaced to break one source.
 */
function world(broken: Routes = {}) {
  let now = Date.parse(T0);
  const server = fakeServer({
    [REGISTRY]: ({ url }) =>
      json(registryReply(...register.filter(({ siren }) => url.includes(`q=${siren}&`)))),
    [BODACC]: ({ url }) => json(url.includes(CAMAIEU) ? camaieuReply : emptyReply),
    [PROVIDERS_URL]: () => json(providersReply()),
    [SEARCH_URL]: () => json(searchReply(pressSource)),
    ...broken,
  });
  const deps = {
    fetchImpl: server.fetchImpl,
    env: vaneEnv,
    clock: () => new Date(now),
    cache: memoryCache(),
  };
  return {
    deps,
    requests: server.requests,
    wait: (milliseconds: number) => {
      now += milliseconds;
    },
  };
}

function toVane(requests: SeenRequest[]): SeenRequest[] {
  return requests.filter(({ url }) => url.startsWith(VANE_URL));
}

const down = () => {
  throw new TypeError("fetch failed");
};

describe("researchCompany", () => {
  it("combines the register, the gazette and the web for a legal entity, searched by its name", async () => {
    const { deps, requests } = world();

    const research = await researchCompany(deps, LEON_GROSSE);

    expect(research).toMatchObject({
      siren: LEON_GROSSE,
      mode: "live",
      queriedAt: T0,
      untrustedSummary: SUMMARY,
      failures: [],
    });
    expect(research.facts.map(({ fact }) => fact)).toEqual([
      "LEON GROSSE (SIREN 745420653): administrative status active.",
      "LEON GROSSE (SIREN 745420653): legal category 5699 (INSEE code).",
      "LEON GROSSE (SIREN 745420653): main activity 41.20B (NAF code).",
      "LEON GROSSE (SIREN 745420653): workforce 1,000 to 1,999 employees.",
      "LEON GROSSE (SIREN 745420653): head office in AIX-LES-BAINS.",
      'LEON GROSSE (SIREN 745420653): web page "Camaïeu placé en liquidation judiciaire" (returned by a web search, content not verified).',
    ]);
    expect(toVane(requests).at(-1)?.body).toMatchObject({
      query:
        "LEON GROSSE (SIREN 745420653): procédures collectives, litiges, retards de paiement, presse",
    });
  });

  it("reports what the gazette published, as facts without the severity hint", async () => {
    const { deps } = world();

    const { facts } = await researchCompany(deps, CAMAIEU);

    expect(facts).toContainEqual({
      fact: 'SIREN 345086177: collective proceedings, "Jugement de conversion en liquidation judiciaire".',
      sourceUrl: "https://www.bodacc.fr/pages/annonces-commerciales-detail/?q.id=id:A202100812603",
      date: "2021-04-25",
    });
  });

  it("says that an announcement exists when its details cannot be read", async () => {
    const unreadable = bodaccReply({ ...liquidation, jugement: "not json" });
    const { deps } = world({ [BODACC]: () => json(unreadable) });

    const { facts } = await researchCompany(deps, CAMAIEU);

    expect(facts).toContainEqual({
      fact: 'SIREN 345086177: a "collective" announcement was published, but its details could not be read.',
      sourceUrl: "https://www.bodacc.fr/pages/annonces-commerciales-detail/?q.id=id:A202100812603",
      date: "2026-11-28",
    });
  });

  it("answers from the cache within 24 hours, without a single request", async () => {
    const { deps, requests, wait } = world();
    const live = await researchCompany(deps, LEON_GROSSE);
    const sent = requests.length;
    wait(24 * HOUR - 1);

    const cached = await researchCompany(deps, LEON_GROSSE);

    expect(cached).toEqual({ ...live, mode: "cache" });
    expect(requests).toHaveLength(sent);
  });

  it("asks the sources again once the cached research is 24 hours old", async () => {
    const { deps, requests, wait } = world();
    await researchCompany(deps, LEON_GROSSE);
    const sent = requests.length;
    wait(24 * HOUR);

    const again = await researchCompany(deps, LEON_GROSSE);

    expect(again).toMatchObject({ mode: "live", queriedAt: "2026-11-29T10:30:00.000Z" });
    expect(requests).toHaveLength(2 * sent);
  });

  it("never searches the web for a sole proprietorship: its name is a person's name", async () => {
    const { deps, requests } = world();

    const research = await researchCompany(deps, PERSON);

    expect(toVane(requests)).toEqual([]);
    expect(research).toMatchObject({ mode: "live", untrustedSummary: null, failures: [] });
    expect(research.facts.map(({ fact }) => fact)).toEqual([
      "SIREN 300000007: administrative status active.",
      "SIREN 300000007: legal category 1000 (INSEE code), a sole proprietorship.",
      "SIREN 300000007: main activity 43.32A (NAF code).",
      "SIREN 300000007: head office in CHAMBERY.",
    ]);
    expect(JSON.stringify([research, requests])).not.toContain(PERSON_NAME);
  });

  it("does not search the web when the register cannot say that the company is a legal entity", async () => {
    const { deps, requests } = world({
      [REGISTRY]: () => json({ erreur: "Trop de requêtes" }, 429),
    });

    const research = await researchCompany(deps, CAMAIEU);

    expect(toVane(requests)).toEqual([]);
    expect(research.failures).toEqual([
      { siren: CAMAIEU, layer: "identity", failure: { reason: "http", status: 429 } },
    ]);
    expect(research.facts).toHaveLength(5);
  });

  it("records a SIREN the register does not know, and searches nothing about it", async () => {
    const { deps, requests } = world();

    const research = await researchCompany(deps, "000000000");

    expect(toVane(requests)).toEqual([]);
    expect(research).toMatchObject({
      facts: [],
      failures: [{ siren: "000000000", layer: "identity", failure: { reason: "not-found" } }],
    });
  });

  it.each([
    ["is not running", { [PROVIDERS_URL]: down }, { reason: "network" }],
    [
      "fails a search",
      { [SEARCH_URL]: () => json({ message: "Search error" }, 500) },
      {
        reason: "http",
        status: 500,
      },
    ],
    [
      "lacks the configured model",
      { [PROVIDERS_URL]: () => json(providersWithoutHaiku()) },
      {
        reason: "model-missing",
        model: "claude-haiku-5-5",
      },
    ],
  ])(
    "decides on the official layers when Vane %s, and records it",
    async (_case, broken, failure) => {
      const { deps } = world(broken);

      const research = await researchCompany(deps, CAMAIEU);

      expect(research.failures).toEqual([{ siren: CAMAIEU, layer: "web", failure }]);
      expect(research.untrustedSummary).toBeNull();
      expect(research.facts).toHaveLength(10);
    },
  );

  it("keeps the register and the web when the gazette is down", async () => {
    const { deps } = world({ [BODACC]: down });

    const research = await researchCompany(deps, LEON_GROSSE);

    expect(research.failures).toEqual([
      { siren: LEON_GROSSE, layer: "legal-events", failure: { reason: "network" } },
    ]);
    expect(research.facts).toHaveLength(6);
  });

  it("does not cache a research with a failed layer, so the next call tries that layer again", async () => {
    const { deps, requests } = world({ [SEARCH_URL]: down });
    await researchCompany(deps, LEON_GROSSE);
    const sent = requests.length;

    const again = await researchCompany(deps, LEON_GROSSE);

    expect(again.mode).toBe("live");
    expect(requests).toHaveLength(2 * sent);
  });

  it.each(["74542065", "745420653&q=x", "../745420653"])(
    "refuses %j before any request: a SIREN is 9 digits",
    async (siren) => {
      const { deps, requests } = world();

      await expect(researchCompany(deps, siren)).rejects.toThrow();
      expect(requests).toEqual([]);
    },
  );
});

describe("researchCase", () => {
  it("researches the supplier then the debtor, and pins their sources in the trace", async () => {
    const { deps } = world();

    const research = await researchCase(deps, LEON_GROSSE, CAMAIEU);

    expect(ResearchTrace.parse(research.trace)).toEqual({
      engine: "vane",
      mode: "live",
      sourcesHash: sourcesHash(research.facts),
      queriedAt: T0,
    });
    expect(research.facts).toHaveLength(6 + 11);
    expect(research.facts[0]?.fact).toContain("LEON GROSSE");
    expect(research.facts.at(-1)?.fact).toContain("CAMAIEU INTERNATIONAL");
    expect(research.failures).toEqual([]);
  });

  it("is served from the cache, with the same sources hash, when both companies are fresh", async () => {
    const { deps, requests, wait } = world();
    const live = await researchCase(deps, LEON_GROSSE, CAMAIEU);
    const sent = requests.length;
    wait(HOUR);

    const cached = await researchCase(deps, LEON_GROSSE, CAMAIEU);

    expect(cached).toEqual({ ...live, trace: { ...live.trace, mode: "cache" } });
    expect(requests).toHaveLength(sent);
  });

  it("is live as soon as one company is, and dated by its oldest research", async () => {
    const { deps, wait } = world();
    await researchCompany(deps, CAMAIEU);
    wait(HOUR);

    const { trace } = await researchCase(deps, LEON_GROSSE, CAMAIEU);

    expect(trace).toMatchObject({ mode: "live", queriedAt: T0 });
  });

  it("lists the failed layers of both companies and still gives the official facts", async () => {
    const { deps } = world({ [SEARCH_URL]: down });

    const research = await researchCase(deps, LEON_GROSSE, CAMAIEU);

    expect(research.failures).toEqual([
      { siren: LEON_GROSSE, layer: "web", failure: { reason: "network" } },
      { siren: CAMAIEU, layer: "web", failure: { reason: "network" } },
    ]);
    expect(research.facts).toHaveLength(5 + 10);
    expect(research.trace.mode).toBe("live");
  });

  it("sends Vane one search at a time", async () => {
    let running = 0;
    let most = 0;
    const { deps } = world({
      [SEARCH_URL]: async () => {
        running += 1;
        most = Math.max(most, running);
        await new Promise((resolve) => setTimeout(resolve, 5));
        running -= 1;
        return json(searchReply(pressSource));
      },
    });

    await researchCase(deps, LEON_GROSSE, CAMAIEU);

    expect(most).toBe(1);
  });
});
