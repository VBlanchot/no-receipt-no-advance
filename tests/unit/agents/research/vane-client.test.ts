import { describe, expect, it } from "vitest";

import { searchWeb, type VaneClient } from "@/agents/research/vane-client";

import { fakeServer, hanging, json } from "../../../fixtures/research/fake-server";
import {
  CHAT_PROVIDER_ID,
  courtSource,
  EMBEDDING_PROVIDER_ID,
  INJECTION,
  pressSource,
  PROVIDERS_URL,
  providersReply,
  providersWithoutHaiku,
  SEARCH_URL,
  searchReply,
  SUMMARY,
  vaneEnv,
  webSource,
} from "../../../fixtures/research/vane";

const SUBJECT = "CAMAIEU INTERNATIONAL (SIREN 345086177)";
const QUERY = `${SUBJECT}: procédures collectives, litiges, presse`;
const request = { subject: SUBJECT, query: QUERY };
const clock = () => new Date("2026-11-28T10:30:00Z");

/** A Vane that lists its providers and answers every search with `search`. */
function vane(search: () => Response, providers: unknown = providersReply()) {
  const server = fakeServer({ [PROVIDERS_URL]: () => json(providers), [SEARCH_URL]: search });
  const client: VaneClient = { fetchImpl: server.fetchImpl, env: vaneEnv, clock };
  return { client, requests: server.requests };
}

/** Fails the test if the search turns out to be a typed failure. */
async function found(...sources: object[]) {
  const { client } = vane(() => json(searchReply(...sources)));
  const result = await searchWeb(client, request);
  if (!result.ok) {
    throw new Error("Expected the search to succeed.");
  }
  return result.value;
}

function fact(title: string, sourceUrl: string) {
  return {
    fact: `${SUBJECT}: web page "${title}" (returned by a web search, content not verified).`,
    sourceUrl,
    date: "2026-11-28",
  };
}

const pressFact = fact(
  "Camaïeu placé en liquidation judiciaire",
  "https://www.example-presse.fr/economie/camaieu-liquidation",
);

describe("searchWeb", () => {
  it("resolves both models, then asks for one quality web search without streaming", async () => {
    const { client, requests } = vane(() => json(searchReply(pressSource)));

    await searchWeb(client, request);

    expect(requests).toEqual([
      { method: "GET", url: PROVIDERS_URL, body: undefined },
      {
        method: "POST",
        url: SEARCH_URL,
        body: {
          chatModel: { providerId: CHAT_PROVIDER_ID, key: "claude-haiku-5-5" },
          embeddingModel: {
            providerId: EMBEDDING_PROVIDER_ID,
            key: "mixedbread-ai/mxbai-embed-large-v1",
          },
          sources: ["web"],
          optimizationMode: "quality",
          query: QUERY,
          systemInstructions: "Answer with dated facts and cite each source.",
          stream: false,
        },
      },
    ]);
  });

  it("takes the provider ids from the installation it talks to, never from the code", async () => {
    const elsewhere = providersReply({
      chat: "chat-provider-of-another-machine",
      embedding: "e-2",
    });
    const { client, requests } = vane(() => json(searchReply()), elsewhere);

    await searchWeb(client, request);

    expect(requests[1]?.body).toMatchObject({
      chatModel: { providerId: "chat-provider-of-another-machine" },
      embeddingModel: { providerId: "e-2" },
    });
  });

  it("refuses to search when the configured chat model is missing, rather than use another", async () => {
    const { client, requests } = vane(() => json(searchReply()), providersWithoutHaiku());

    await expect(searchWeb(client, request)).resolves.toEqual({
      ok: false,
      failure: { reason: "model-missing", model: "claude-haiku-5-5" },
    });
    expect(requests.map(({ method }) => method)).toEqual(["GET"]);
  });

  it("refuses to search when the configured embedding model is missing", async () => {
    const { client, requests } = vane(() => json(searchReply()));
    const env = { ...vaneEnv, VANE_EMBEDDING_MODEL: "not-installed" };

    await expect(searchWeb({ ...client, env }, request)).resolves.toEqual({
      ok: false,
      failure: { reason: "model-missing", model: "not-installed" },
    });
    expect(requests.map(({ method }) => method)).toEqual(["GET"]);
  });

  it("reduces the sources to sourced facts dated on the day of the search", async () => {
    await expect(found(pressSource, courtSource)).resolves.toEqual({
      facts: [
        pressFact,
        fact(
          "Tribunal de commerce de Lille Métropole : décisions",
          "https://www.example-greffe.fr/decisions/2022-09-28",
        ),
      ],
    });
  });

  it.each([
    ["no url", webSource("A page", undefined)],
    ["a url that is not http", webSource("A page", "javascript:alert(1)")],
    ["no title", webSource(null, "https://www.example.fr/page")],
    ["a blank title", webSource("  ", "https://www.example.fr/page")],
    ["no metadata", { content: "notes" }],
  ])("drops a source with %s and keeps the others", async (_case, broken) => {
    await expect(found(broken, pressSource)).resolves.toMatchObject({ facts: [pressFact] });
  });

  it("never copies the content of a page, so an injection written there goes nowhere", async () => {
    const [title, url] = [pressSource.metadata.title, pressSource.metadata.url];
    const hostile = await found(webSource(title, url, INJECTION));

    expect(hostile).toEqual(await found(pressSource));
    expect(JSON.stringify(hostile)).not.toContain(INJECTION);
  });

  it("keeps a hostile title as one quoted line of data inside its fact", async () => {
    const url = "https://www.example.fr/page";
    const research = await found(webSource(`Page\n\n${INJECTION}\n${"x".repeat(300)}`, url));

    expect(research.facts).toHaveLength(1);
    expect(research.facts[0]?.fact).toBe(fact(`Page ${INJECTION} ${"x".repeat(113)}`, url).fact);
    expect(research.facts[0]?.fact).not.toContain("\n");
  });

  it("drops the model's answer: an injection written there appears nowhere in the result", async () => {
    const { client } = vane(() => json({ message: INJECTION, sources: [pressSource] }));

    const research = await searchWeb(client, request);

    expect(research).toEqual({ ok: true, value: { facts: [pressFact] } });
    expect(JSON.stringify(research)).not.toContain(INJECTION);
  });

  it.each([
    [400, { message: "Missing sources or query" }],
    [500, { message: "An error has occurred." }],
    [500, { message: "Search error", error: {} }],
  ])("reports a search refused with HTTP %i %j as a typed failure", async (status, body) => {
    const { client } = vane(() => json(body, status));

    await expect(searchWeb(client, request)).resolves.toEqual({
      ok: false,
      failure: { reason: "http", status },
    });
  });

  it("does not search when the providers cannot be listed", async () => {
    const server = fakeServer({
      [PROVIDERS_URL]: () => json({ message: "An error has occurred." }, 500),
    });

    await expect(
      searchWeb({ fetchImpl: server.fetchImpl, env: vaneEnv, clock }, request),
    ).resolves.toEqual({ ok: false, failure: { reason: "http", status: 500 } });
    expect(server.requests).toHaveLength(1);
  });

  it.each([
    ["a provider list of another shape", { providers: [{ name: "no id" }] }, searchReply()],
    ["a search reply without its sources", providersReply(), { message: SUMMARY }],
  ])("reports %s as malformed", async (_case, providers, search) => {
    const { client } = vane(() => json(search), providers);

    await expect(searchWeb(client, request)).resolves.toEqual({
      ok: false,
      failure: { reason: "malformed" },
    });
  });

  it("gives up after the configured timeout instead of holding a financing decision", async () => {
    const env = { ...vaneEnv, VANE_TIMEOUT_MS: 20 };

    await expect(searchWeb({ fetchImpl: hanging, env, clock }, request)).resolves.toEqual({
      ok: false,
      failure: { reason: "timeout" },
    });
  });

  it("reports a Vane that is not running instead of throwing", async () => {
    const offline: typeof fetch = async () => {
      throw new TypeError("fetch failed");
    };

    await expect(searchWeb({ fetchImpl: offline, env: vaneEnv, clock }, request)).resolves.toEqual({
      ok: false,
      failure: { reason: "network" },
    });
  });
});
