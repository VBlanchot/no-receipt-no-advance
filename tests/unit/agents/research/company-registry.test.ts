import { describe, expect, it } from "vitest";

import { identityFacts, lookupCompany } from "@/agents/research/company-registry";

import {
  ceasedCompany,
  leonGrosse,
  PERSON_NAME,
  registryReply,
  soleProprietorship,
} from "../../../fixtures/research/recherche-entreprises";

const LEON_GROSSE_URL =
  "https://recherche-entreprises.api.gouv.fr/search?q=745420653&minimal=true&include=siege,complements&page=1&per_page=1";
const clock = () => new Date("2026-11-28T10:30:00Z");

function replying(body: unknown, status = 200): typeof fetch {
  return async () => new Response(JSON.stringify(body), { status });
}

/** Fails the test if the lookup turns out to be a typed failure. */
async function found(body: unknown, siren: string) {
  const result = await lookupCompany(replying(body), siren);
  if (!result.ok || result.value === null) {
    throw new Error("Expected the company to be found.");
  }
  return result.value;
}

describe("lookupCompany", () => {
  it("reads the identity of a legal entity from the open register", async () => {
    const requested: unknown[] = [];
    const fake: typeof fetch = async (url) => {
      requested.push(url);
      return new Response(JSON.stringify(registryReply(leonGrosse)));
    };

    await expect(lookupCompany(fake, "745420653")).resolves.toEqual({
      ok: true,
      value: {
        siren: "745420653",
        name: "LEON GROSSE",
        nafCode: "41.20B",
        workforceBracket: "42",
        headOfficeCity: "AIX-LES-BAINS",
        legalCategory: "5699",
        isSoleProprietorship: false,
        active: true,
      },
    });
    expect(requested).toEqual([LEON_GROSSE_URL]);
  });

  it("returns null for a SIREN the register does not know (200 with no result)", async () => {
    await expect(lookupCompany(replying(registryReply()), "000000000")).resolves.toEqual({
      ok: true,
      value: null,
    });
  });

  it("never takes another company for the one asked", async () => {
    await expect(lookupCompany(replying(registryReply(leonGrosse)), "552037806")).resolves.toEqual({
      ok: true,
      value: null,
    });
  });

  it("flags a ceased company as not active", async () => {
    const identity = await found(registryReply(ceasedCompany), "351681069");

    expect(identity).toMatchObject({ name: "CAMAIEU", active: false, workforceBracket: "NN" });
  });

  it.each([
    ["the legal category 1000 and the flag", soleProprietorship],
    ["the legal category 1000 alone", { ...soleProprietorship, complements: {} }],
    ["the flag alone", { ...soleProprietorship, nature_juridique: "5710" }],
  ])("exposes no name for a sole proprietorship marked by %s", async (_case, record) => {
    const withLegalName = { ...record, nom_raison_sociale: PERSON_NAME };
    const identity = await found(registryReply(withLegalName), soleProprietorship.siren);

    expect(identity).toMatchObject({ name: null, isSoleProprietorship: true, active: true });
    expect(JSON.stringify(identity)).not.toContain(PERSON_NAME);
    expect(JSON.stringify(identityFacts(identity, clock))).not.toContain(PERSON_NAME);
  });

  it.each([429, 500])("reports HTTP %i as a typed failure", async (status) => {
    const body = { erreur: "Trop de requêtes" };

    await expect(lookupCompany(replying(body, status), "745420653")).resolves.toEqual({
      ok: false,
      failure: { reason: "http", status },
    });
  });

  it.each([
    ["no result list", { total_results: 1 }],
    [
      "a record without its legal category",
      registryReply({ ...leonGrosse, nature_juridique: null }),
    ],
    ["a record without a valid SIREN", registryReply({ ...leonGrosse, siren: "74542065" })],
  ])("reports a body with %s as malformed", async (_case, body) => {
    await expect(lookupCompany(replying(body), "745420653")).resolves.toEqual({
      ok: false,
      failure: { reason: "malformed" },
    });
  });

  it.each(["74542065", "745 420 653", "745420653&q=x", ""])(
    "refuses %j before any request: a SIREN is 9 digits",
    async (siren) => {
      let calls = 0;
      const fake: typeof fetch = async () => {
        calls += 1;
        return new Response("{}");
      };

      await expect(lookupCompany(fake, siren)).rejects.toThrow();
      expect(calls).toBe(0);
    },
  );
});

describe("identityFacts", () => {
  it("states what the register says, sourced and dated on the day of the lookup", async () => {
    const identity = await found(registryReply(leonGrosse), "745420653");
    const source = { sourceUrl: LEON_GROSSE_URL, date: "2026-11-28" };

    expect(identityFacts(identity, clock)).toEqual([
      { fact: "LEON GROSSE (SIREN 745420653): administrative status active.", ...source },
      { fact: "LEON GROSSE (SIREN 745420653): legal category 5699 (INSEE code).", ...source },
      { fact: "LEON GROSSE (SIREN 745420653): main activity 41.20B (NAF code).", ...source },
      { fact: "LEON GROSSE (SIREN 745420653): workforce 1,000 to 1,999 employees.", ...source },
      { fact: "LEON GROSSE (SIREN 745420653): head office in AIX-LES-BAINS.", ...source },
    ]);
  });

  it("says that a company has ceased", async () => {
    const identity = await found(registryReply(ceasedCompany), "351681069");

    expect(identityFacts(identity, clock).map(({ fact }) => fact)).toEqual([
      "CAMAIEU (SIREN 351681069): administrative status ceased.",
      "CAMAIEU (SIREN 351681069): legal category 5499 (INSEE code).",
      "CAMAIEU (SIREN 351681069): main activity 31.09B (NAF code).",
      "CAMAIEU (SIREN 351681069): workforce none (non-employer unit).",
      "CAMAIEU (SIREN 351681069): head office in TOUQUIN.",
    ]);
  });

  it("names a sole proprietorship by its SIREN and leaves out what the register does not give", async () => {
    const identity = await found(registryReply(soleProprietorship), soleProprietorship.siren);

    expect(identityFacts(identity, clock).map(({ fact }) => fact)).toEqual([
      "SIREN 300000007: administrative status active.",
      "SIREN 300000007: legal category 1000 (INSEE code), a sole proprietorship.",
      "SIREN 300000007: main activity 43.32A (NAF code).",
      "SIREN 300000007: head office in CHAMBERY.",
    ]);
  });
});
