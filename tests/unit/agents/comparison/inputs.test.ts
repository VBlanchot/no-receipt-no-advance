import { describe, expect, it, vi } from "vitest";

import { comparisonInputs } from "@/agents/comparison/inputs";
import { DEMO_CASES } from "@/agents/demo-cases";
import { sourcesHash } from "@/agents/research/sources-hash";

import { companyResearch } from "../../../fixtures/comparison";

const LEON_GROSSE = "745420653";
const VINCI = "552037806";
const CAMAIEU = "345086177";

function recordedResearch() {
  return vi.fn((siren: string) => Promise.resolve(companyResearch(siren)));
}

describe("comparisonInputs", () => {
  it("prepares the five demo cases, with the invoice amount as sompi", async () => {
    const { cases } = await comparisonInputs(recordedResearch());

    expect(cases.map(({ key }) => key)).toEqual(DEMO_CASES.map(({ key }) => key));
    expect(cases[0]?.input).toMatchObject({
      invoice: { number: "FA-2026-0042", amount: 1_000_000_000n },
      documentText: DEMO_CASES[0]?.documentText,
    });
  });

  it("researches each company once, one after the other, whatever the number of cases", async () => {
    const research = recordedResearch();

    const { companies } = await comparisonInputs(research);

    expect(research.mock.calls).toEqual([[LEON_GROSSE], [VINCI], [CAMAIEU]]);
    expect(companies.map(({ siren }) => siren)).toEqual([LEON_GROSSE, VINCI, CAMAIEU]);
  });

  it("gives the risk agent the facts of the supplier and of the debtor of each invoice", async () => {
    const { cases } = await comparisonInputs(recordedResearch());

    const inProceedings = cases.find(({ key }) => key === "debtor-in-proceedings");

    expect(inProceedings?.input.research.facts).toEqual([
      ...companyResearch(LEON_GROSSE).facts,
      ...companyResearch(CAMAIEU).facts,
    ]);
  });

  it("traces the research of a case as it was made: its mode, its date and the hash of its sources", async () => {
    const research = (siren: string) =>
      Promise.resolve(
        companyResearch(siren, { mode: "live", queriedAt: "2026-11-28T13:05:00.000Z" }),
      );

    const { cases } = await comparisonInputs(research);

    expect(cases[0]?.input.research.trace).toEqual({
      engine: "vane",
      mode: "live",
      sourcesHash: sourcesHash([
        ...companyResearch(LEON_GROSSE).facts,
        ...companyResearch(VINCI).facts,
      ]),
      queriedAt: "2026-11-28T13:05:00.000Z",
    });
  });
});
