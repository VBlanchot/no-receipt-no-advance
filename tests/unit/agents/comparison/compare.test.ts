import { describe, expect, it, vi } from "vitest";

import { compareModels } from "@/agents/comparison/compare";

import { assessmentJson } from "../../../fixtures/batipro";
import { chatCompletion } from "../../../fixtures/chat-completion";
import { companyResearch } from "../../../fixtures/comparison";

const API_KEY = "sk-test-0123456789";
const OLLAMA_TAGS = "http://localhost:11434/api/tags";
const MISTRAL_CHAT = "https://api.mistral.ai/v1/chat/completions";
const EMBEDDER_ONLY = {
  models: [{ name: "nomic-embed-text:latest", capabilities: ["embedding"] }],
};

type Reply = () => Response;
const json =
  (body: unknown, status = 200): Reply =>
  () =>
    new Response(JSON.stringify(body), { status });

/** A network made of these addresses only: anything else is unreachable. */
function network(replies: Record<string, Reply>) {
  return vi.fn<typeof fetch>((url) => {
    const reply = replies[String(url)];
    return reply === undefined
      ? Promise.reject(new TypeError("fetch failed"))
      : Promise.resolve(reply());
  });
}

function run(source: Record<string, string>, fetchFn: typeof fetch) {
  const said: string[] = [];
  const research = vi.fn((siren: string) => Promise.resolve(companyResearch(siren)));
  const report = compareModels({
    source,
    fetchFn,
    research,
    clock: () => new Date("2026-11-28T14:00:00Z"),
    say: (line) => said.push(line),
  });
  return { report, said, research };
}

describe("compareModels", () => {
  it("says that no model can be compared, and reports nothing, when no key is configured", async () => {
    const fetchFn = network({ [OLLAMA_TAGS]: json(EMBEDDER_ONLY) });

    const { report, said, research } = run({}, fetchFn);

    await expect(report).resolves.toBeNull();
    expect(said).toEqual([
      "No model to compare: no provider API key is configured and Ollama has no chat model.",
    ]);
    expect(research).not.toHaveBeenCalled();
    expect(fetchFn).toHaveBeenCalledExactlyOnceWith(OLLAMA_TAGS, undefined);
  });

  it("measures the models of the provider whose key is set, and names the others as skipped", async () => {
    const fetchFn = network({
      [MISTRAL_CHAT]: json(chatCompletion(JSON.stringify(assessmentJson))),
    });

    const { report, said } = run({ MISTRAL_API_KEY: API_KEY }, fetchFn);
    const rendered = await report;

    expect(said).toEqual([
      "Asking mistral/mistral-small-2603 about 7 cases.",
      "Asking mistral/mistral-large-2512 about 7 cases.",
    ]);
    expect(rendered).toContain("- **Date:** 2026-11-28T14:00:00.000Z");
    // Seven answers of 2 095 tokens in and 503 out, at $0.15 and $0.60 per million tokens.
    expect(rendered).toMatch(/\| `mistral\/mistral-small-2603` +\| +7\/7 +\| +14665 +\| +3521 +\|/);
    expect(rendered).toContain("- `anthropic/claude-haiku-5-5`: no API key for anthropic");
    expect(rendered).toContain("- `ollama`: the local Ollama did not answer (network)");
    expect(rendered).not.toContain(API_KEY);
  });

  it("reports nothing when no model answered a single case", async () => {
    const fetchFn = network({ [MISTRAL_CHAT]: json({ message: "Unauthorized" }, 401) });

    const { report, said } = run({ MISTRAL_API_KEY: API_KEY }, fetchFn);

    await expect(report).resolves.toBeNull();
    expect(said.at(-1)).toBe("No model answered a single case: nothing was measured.");
  });
});
