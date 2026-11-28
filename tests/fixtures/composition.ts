// What the composition root is given in a test: an environment, a clock, an empty research cache
// and a network that only exists as far as the test says.
import { vi } from "vitest";

import { DEMO_CASES } from "@/agents/demo-cases";
import { memoryCache } from "@/agents/research/research-cache";
import { Invoice } from "@/domain/entities";
import { loadEnv } from "@/infrastructure/config/env";

import { IN_MEMORY } from "./database";
import { emptyReply } from "./research/bodacc";
import { fakeServer, json } from "./research/fake-server";
import { leonGrosse, registryReply } from "./research/recherche-entreprises";
import {
  pressSource,
  PROVIDERS_URL,
  providersReply,
  SEARCH_URL,
  searchReply,
} from "./research/vane";

export const NOW = "2026-11-28T10:00:00.000Z";
export const LEON_GROSSE = "745420653";
export const VINCI = "552037806";

export const REGISTRY_URL = "https://recherche-entreprises.api.gouv.fr/search";
export const BODACC_URL = "https://bodacc-datadila.opendatasoft.com/";
export const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";

/** A model is chosen and has its key: the decision is asked live. */
export const WITH_MODEL = { AI_PROVIDER: "anthropic", ANTHROPIC_API_KEY: "sk-ant-test-0123456789" };
/** What the fake model bills for one answer: 1 400 micro-USD on Claude Haiku 5.5. */
export const BILLED = { inputTokens: 10_000, outputTokens: 800, costMicroUsd: 1_400 };

type Routes = Parameters<typeof fakeServer>[0];

/** A demo case as the API receives it. */
export function demoCase(key: string) {
  const demo = DEMO_CASES.find((one) => one.key === key);
  if (demo === undefined) {
    throw new Error(`No demo case "${key}".`);
  }
  return { ...demo, invoice: Invoice.parse(demo.invoice) };
}

/** The Anthropic Messages API answering `answer`, billed as BILLED. */
export function modelAnswering(answer: unknown): Routes {
  const message = {
    content: [{ type: "text", text: JSON.stringify(answer) }],
    stop_reason: "end_turn",
    usage: { input_tokens: BILLED.inputTokens, output_tokens: BILLED.outputTokens },
  };
  return { [ANTHROPIC_URL]: () => json(message) };
}

const vinci = { ...leonGrosse, siren: VINCI, nom_complet: "VINCI", nom_raison_sociale: "VINCI" };

/** The register, the gazette and Vane, answering about the two companies of the nominal case. */
export const RESEARCH_SOURCES: Routes = {
  [REGISTRY_URL]: ({ url }) =>
    json(registryReply(...[leonGrosse, vinci].filter(({ siren }) => url.includes(`q=${siren}&`)))),
  [BODACC_URL]: () => json(emptyReply),
  [PROVIDERS_URL]: () => json(providersReply()),
  [SEARCH_URL]: () => json(searchReply(pressSource)),
};

/**
 * The wiring of a composition. Only `routes` exist on its network: any other request throws, and
 * every request is recorded, so "offline" is something a test can assert. Its database is in
 * memory unless the source names one.
 */
export function wiringFor(source: Record<string, string>, routes: Routes = {}) {
  const server = fakeServer(routes);
  const log = { warn: vi.fn() };
  const wiring = {
    env: loadEnv({ DATABASE_URL: IN_MEMORY, ...source }),
    fetchImpl: server.fetchImpl,
    now: () => new Date(NOW),
    cache: memoryCache(),
    log,
  };
  return { wiring, requests: server.requests, log };
}
