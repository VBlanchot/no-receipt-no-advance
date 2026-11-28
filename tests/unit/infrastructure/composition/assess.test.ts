import { describe, expect, it } from "vitest";

import { RISK_PROMPT_V1 } from "@/agents/prompts/risk.v1";
import { sourcesHash } from "@/agents/research/sources-hash";
import { sha256Hex } from "@/financing-ledger/receipt";
import { assessFromEnv } from "@/infrastructure/composition/assess";

import {
  ANTHROPIC_URL,
  BILLED,
  BODACC_URL,
  demoCase,
  LEON_GROSSE,
  modelAnswering,
  NOW,
  REGISTRY_URL,
  RESEARCH_SOURCES,
  VINCI,
  wiringFor,
  WITH_MODEL,
} from "../../../fixtures/composition";
import { json } from "../../../fixtures/research/fake-server";
import { SEARCH_URL } from "../../../fixtures/research/vane";

const nominal = demoCase("nominal");
const asked = { invoice: nominal.invoice, documentText: nominal.documentText };
/** What the model answers: the seed with another score, so a live answer cannot pass for it. */
const liveAnswer = { ...nominal.seedAssessment, score: 77 };
const NO_USAGE = { inputTokens: 0, outputTokens: 0, costMicroUsd: 0 };
const YESTERDAY = "2026-11-27T16:00:00.000Z";

const recorded = (siren: string) => ({
  siren,
  queriedAt: YESTERDAY,
  facts: [
    {
      fact: `SIREN ${siren}: an active legal unit in the public register.`,
      sourceUrl: `https://recherche-entreprises.api.gouv.fr/search?q=${siren}`,
      date: "2026-11-27",
    },
  ],
  untrustedSummary: null,
});

const hosts = (requests: { url: string }[]) => [
  ...new Set(requests.map(({ url }) => new URL(url).host)),
];

describe("assessFromEnv on an empty environment", () => {
  it("answers from the seed and an empty research, each labelled as such, without a request", async () => {
    const { wiring, requests, log } = wiringFor({});

    const opinion = await assessFromEnv(wiring)(asked);

    expect(opinion).toEqual({
      assessment: nominal.seedAssessment,
      source: "seed",
      model: { provider: "seed", name: "seed", promptHash: sha256Hex(RISK_PROMPT_V1) },
      usage: NO_USAGE,
      research: { engine: "vane", mode: "cache", sourcesHash: sourcesHash([]), queriedAt: NOW },
    });
    expect(requests).toEqual([]);
    expect(log.warn).not.toHaveBeenCalled();
  });

  it("serves the research recorded earlier, as cache and with its own date, still offline", async () => {
    const { wiring, requests } = wiringFor({});
    await wiring.cache.write(recorded(LEON_GROSSE));
    await wiring.cache.write(recorded(VINCI));

    const { research } = await assessFromEnv(wiring)(asked);

    expect(research).toEqual({
      engine: "vane",
      mode: "cache",
      sourcesHash: sourcesHash([...recorded(LEON_GROSSE).facts, ...recorded(VINCI).facts]),
      queriedAt: YESTERDAY,
    });
    expect(requests).toEqual([]);
  });
});

describe("assessFromEnv with a model and no live research", () => {
  it("asks the model only, hands it the recorded facts, and bills the call", async () => {
    const { wiring, requests } = wiringFor(WITH_MODEL, modelAnswering(liveAnswer));
    await wiring.cache.write(recorded(VINCI));

    const opinion = await assessFromEnv(wiring)(asked);

    expect(opinion).toMatchObject({
      assessment: liveAnswer,
      source: "live",
      model: { provider: "anthropic", name: "claude-haiku-5-5" },
      usage: BILLED,
      research: { mode: "cache" },
    });
    expect(requests.map(({ url }) => url)).toEqual([ANTHROPIC_URL]);
    expect(JSON.stringify(requests[0]?.body)).toContain(recorded(VINCI).facts[0]?.sourceUrl);
  });

  it("falls back to the seed when the model is down, bills nothing, and reports why", async () => {
    const down = { [ANTHROPIC_URL]: () => json({ type: "error" }, 529) };
    const { wiring, log } = wiringFor(WITH_MODEL, down);

    const opinion = await assessFromEnv(wiring)(asked);

    expect(opinion).toMatchObject({
      assessment: nominal.seedAssessment,
      source: "seed-fallback",
      model: { provider: "anthropic", name: "claude-haiku-5-5" },
      usage: NO_USAGE,
    });
    expect(opinion).not.toHaveProperty("failure");
    expect(log.warn).toHaveBeenCalledWith(
      { failure: expect.stringContaining("529") },
      expect.stringContaining("seed"),
    );
  });

  it("refuses to start with a provider that has no default model and none chosen", () => {
    const { wiring } = wiringFor({ AI_PROVIDER: "openai", OPENAI_API_KEY: "sk-test" });

    expect(() => assessFromEnv(wiring)).toThrow(/AI_MODEL is required/);
  });
});

describe("assessFromEnv with RESEARCH_LIVE", () => {
  const live = { ...WITH_MODEL, RESEARCH_LIVE: "true" };

  it("asks the register, the gazette and the web, then the model, and says the research is live", async () => {
    const routes = { ...RESEARCH_SOURCES, ...modelAnswering(liveAnswer) };
    const { wiring, requests, log } = wiringFor(live, routes);

    const opinion = await assessFromEnv(wiring)(asked);

    expect(opinion).toMatchObject({ source: "live", usage: BILLED, research: { mode: "live" } });
    expect(hosts(requests)).toEqual([
      new URL(REGISTRY_URL).host,
      new URL(BODACC_URL).host,
      new URL(SEARCH_URL).host,
      new URL(ANTHROPIC_URL).host,
    ]);
    expect(log.warn).not.toHaveBeenCalled();
  });

  it("researches live with no model too: the seed answers, the sources are still asked", async () => {
    const { wiring, requests } = wiringFor({ RESEARCH_LIVE: "true" }, RESEARCH_SOURCES);

    const opinion = await assessFromEnv(wiring)(asked);

    expect(opinion).toMatchObject({ source: "seed", research: { mode: "live" } });
    expect(hosts(requests)).not.toContain(new URL(ANTHROPIC_URL).host);
  });

  it("still decides when a source is down, and reports the layer without naming the company", async () => {
    const gazetteDown = { ...RESEARCH_SOURCES, [BODACC_URL]: () => json({}, 503) };
    const { wiring, log } = wiringFor(live, { ...gazetteDown, ...modelAnswering(liveAnswer) });

    const opinion = await assessFromEnv(wiring)(asked);

    expect(opinion.source).toBe("live");
    expect(log.warn).toHaveBeenCalledTimes(1);
    expect(log.warn).toHaveBeenCalledWith(
      { layers: ["legal-events: http", "legal-events: http"] },
      expect.stringContaining("research"),
    );
  });
});
