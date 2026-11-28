import { describe, expect, it } from "vitest";

import { fetchLegalEvents } from "@/agents/research/bodacc";

import {
  ADMINISTRATOR_NAME,
  bodaccReply,
  camaieuReply,
  emptyReply,
  liquidation,
  odsqlError,
  receivershipOpening,
  vinciReply,
} from "../../../fixtures/research/bodacc";

const RECORDS =
  "https://bodacc-datadila.opendatasoft.com/api/explore/v2.1/catalog/datasets/annonces-commerciales/records";
const CAMAIEU = "345086177";
const OPENING_URL =
  "https://www.bodacc.fr/pages/annonces-commerciales-detail/?q.id=id:A20200107658";

function replying(body: unknown, status = 200): typeof fetch {
  return async () => new Response(JSON.stringify(body), { status });
}

/** Fails the test if the source turns out to be a typed failure. */
async function events(body: unknown, siren = CAMAIEU) {
  const result = await fetchLegalEvents(replying(body), siren);
  if (!result.ok) {
    throw new Error("Expected the source to answer.");
  }
  return result.value;
}

describe("fetchLegalEvents", () => {
  it("asks for both spellings of the SIREN, the four families, newest first", async () => {
    const requested: string[] = [];
    const fake: typeof fetch = async (url) => {
      requested.push(String(url));
      return new Response(JSON.stringify(emptyReply));
    };

    await fetchLegalEvents(fake, CAMAIEU);

    const url = new URL(requested[0] ?? "");
    expect(requested).toHaveLength(1);
    expect(url.origin + url.pathname).toBe(RECORDS);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      where:
        '(registre="345086177" or registre="345 086 177") and familleavis in ("collective","conciliation","radiation","dpc")',
      order_by: "dateparution desc",
      limit: "100",
    });
  });

  it("rates the opening of collective proceedings as high, with its public source", async () => {
    const { findings, unreadable } = await events(camaieuReply);

    expect(unreadable).toEqual([]);
    expect(findings).toContainEqual({
      fact: "SIREN 345086177: collective proceedings, \"Jugement d'ouverture d'une procédure de redressement judiciaire\".",
      sourceUrl: OPENING_URL,
      date: "2020-06-04",
      severity: "high",
    });
  });

  it("classifies every announcement of a company under collective proceedings", async () => {
    const { findings } = await events(camaieuReply);

    expect(findings.map(({ date, severity, fact }) => [date, severity, fact])).toEqual([
      [
        "2021-04-25",
        "high",
        'SIREN 345086177: collective proceedings, "Jugement de conversion en liquidation judiciaire".',
      ],
      [
        "2020-08-26",
        "medium",
        'SIREN 345086177: collective proceedings, "Jugement arrêtant un plan de cession".',
      ],
      [
        "2020-06-04",
        "high",
        "SIREN 345086177: collective proceedings, \"Jugement d'ouverture d'une procédure de redressement judiciaire\".",
      ],
      [
        "2019-03-29",
        "medium",
        "SIREN 345086177: conciliation procedure, \"Jugement d'homologation de l'accord\".",
      ],
      [
        "2009-06-17",
        "low",
        'SIREN 345086177: annual accounts filed for the financial year closed on 2007-12-31 ("Comptes annuels et rapports").',
      ],
    ]);
  });

  it.each(["sauvegarde", "redressement", "liquidation"])(
    "rates a judgment that mentions %s as high",
    async (word) => {
      const jugement = JSON.stringify({ nature: `Jugement arrêtant le plan de ${word}` });
      const { findings } = await events(bodaccReply({ ...receivershipOpening, jugement }));

      expect(findings.map(({ severity }) => severity)).toEqual(["high"]);
    },
  );

  it("finds nothing alarming for a company that only files its accounts", async () => {
    const { findings, unreadable } = await events(vinciReply, "552037806");

    expect(unreadable).toEqual([]);
    expect(findings).toEqual([
      {
        fact: 'SIREN 552037806: annual accounts filed for the financial year closed on 2025-12-31 ("Comptes annuels et rapports").',
        sourceUrl:
          "https://www.bodacc.fr/pages/annonces-commerciales-detail/?q.id=id:C202600847353",
        date: "2026-05-02",
        severity: "low",
      },
    ]);
  });

  it("returns no finding for a company with no announcement", async () => {
    await expect(fetchLegalEvents(replying(emptyReply), "552037806")).resolves.toEqual({
      ok: true,
      value: { findings: [], unreadable: [] },
    });
  });

  it("rates a striking-off as high, whether or not the record explains it", async () => {
    const radiation = { ...receivershipOpening, familleavis: "radiation", jugement: null };
    const explained = JSON.stringify({ commentaire: "Radiation d'office" });
    const { findings } = await events(
      bodaccReply(radiation, { ...radiation, radiationaurcs: explained }),
    );

    expect(findings.map(({ severity, fact }) => [severity, fact])).toEqual([
      ["high", "SIREN 345086177: struck off the trade and companies register (radiation)."],
      ["high", "SIREN 345086177: struck off the trade and companies register (radiation)."],
    ]);
  });

  it("flags a cancellation notice instead of counting it as new proceedings", async () => {
    const cancellation = {
      ...receivershipOpening,
      id: "A20200120001",
      dateparution: "2020-07-01",
      typeavis: "annulation",
      url_complete:
        "https://www.bodacc.fr/pages/annonces-commerciales-detail/?q.id=id:A20200120001",
    };
    const { findings } = await events(bodaccReply(cancellation, receivershipOpening));

    expect(findings.map(({ date, severity }) => [date, severity])).toEqual([
      ["2020-07-01", "low"],
      ["2020-06-04", "high"],
    ]);
    expect(findings[0]?.fact).toBe(
      'SIREN 345086177: cancellation notice (annulation) of an earlier "collective" announcement; it does not say which one, so a fact listed here may no longer stand.',
    );
  });

  it.each([
    ["JSON text cut in the middle", '{"famille": "Jugement d\'ouverture", "nature": '],
    ["JSON text of another shape", '{"famille": "Jugement d\'ouverture"}'],
    ["text that is not JSON", "Jugement d'ouverture"],
    ["no details at all", null],
  ])("skips a judgment with %s and says so, without crashing", async (_case, jugement) => {
    const broken = { ...receivershipOpening, jugement };
    const { findings, unreadable } = await events(bodaccReply(liquidation, broken));

    expect(unreadable).toEqual([
      { id: "A20200107658", family: "collective", sourceUrl: OPENING_URL },
    ]);
    expect(findings.map(({ date }) => date)).toEqual(["2021-04-25"]);
  });

  it("skips an account filing whose details cannot be read", async () => {
    const filing = { ...receivershipOpening, familleavis: "dpc", depot: '{"dateCloture": "2025' };
    const { findings, unreadable } = await events(bodaccReply(filing));

    expect(findings).toEqual([]);
    expect(unreadable).toMatchObject([{ id: "A20200107658", family: "dpc" }]);
  });

  it.each([
    ["no public page", null],
    ["a public page that is not a URL", "voir le bulletin"],
  ])("cites the API record when the announcement has %s", async (_case, url_complete) => {
    const { findings } = await events(bodaccReply({ ...receivershipOpening, url_complete }));

    expect(findings.map(({ sourceUrl }) => sourceUrl)).toEqual([
      `${RECORDS}?where=id%3D%22A20200107658%22`,
    ]);
  });

  it("copies no name from an announcement: neither the company's nor an administrator's", async () => {
    const text = JSON.stringify(await events(camaieuReply));

    expect(text).not.toContain(ADMINISTRATOR_NAME);
    expect(text).not.toContain("CAMAIEU");
  });

  it.each([
    [400, odsqlError],
    [429, {}],
    [500, {}],
  ])("reports HTTP %i as a typed failure", async (status, body) => {
    await expect(fetchLegalEvents(replying(body, status), CAMAIEU)).resolves.toEqual({
      ok: false,
      failure: { reason: "http", status },
    });
  });

  it.each([
    ["no result list", { total_count: 1 }],
    ["a record without its publication date", bodaccReply({ ...liquidation, dateparution: null })],
    ["a family that was not asked for", bodaccReply({ ...liquidation, familleavis: "vente" })],
  ])("reports a reply with %s as malformed", async (_case, body) => {
    await expect(fetchLegalEvents(replying(body), CAMAIEU)).resolves.toEqual({
      ok: false,
      failure: { reason: "malformed" },
    });
  });

  it.each(["34508617", '345086177" or registre="552037806', ""])(
    "refuses %j before any request: the SIREN is written into the query",
    async (siren) => {
      let calls = 0;
      const fake: typeof fetch = async () => {
        calls += 1;
        return new Response("{}");
      };

      await expect(fetchLegalEvents(fake, siren)).rejects.toThrow();
      expect(calls).toBe(0);
    },
  );
});
