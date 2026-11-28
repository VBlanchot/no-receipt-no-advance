import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { fileCache, memoryCache } from "@/agents/research/research-cache";

const research = {
  siren: "745420653",
  queriedAt: "2026-11-28T10:30:00.000Z",
  facts: [
    {
      fact: "LEON GROSSE (SIREN 745420653): administrative status active.",
      sourceUrl: "https://recherche-entreprises.api.gouv.fr/search?q=745420653",
      date: "2026-11-28",
    },
  ],
};

describe("memoryCache", () => {
  it("knows nothing about a company until its research is written", async () => {
    const cache = memoryCache();

    await expect(cache.read("745420653")).resolves.toBeNull();
    await cache.write(research);

    await expect(cache.read("745420653")).resolves.toEqual(research);
    await expect(cache.read("552037806")).resolves.toBeNull();
  });
});

describe("fileCache", () => {
  let directory: string;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "nrna-research-"));
  });

  afterEach(async () => {
    await rm(directory, { recursive: true });
  });

  it("keeps a research across restarts, one file per company", async () => {
    const nested = join(directory, "not", "created", "yet");

    await fileCache(nested).write(research);

    await expect(fileCache(nested).read("745420653")).resolves.toEqual(research);
    await expect(fileCache(nested).read("552037806")).resolves.toBeNull();
    expect(JSON.parse(await readFile(join(nested, "745420653.json"), "utf8"))).toEqual(research);
  });

  it("reads a file recorded with the model's summary, and leaves the summary behind", async () => {
    const recorded = JSON.stringify({ ...research, untrustedSummary: "## Overview" });
    await writeFile(join(directory, "745420653.json"), recorded);

    await expect(fileCache(directory).read("745420653")).resolves.toEqual(research);
  });

  it.each([
    ["a file cut in the middle", '{"siren":"7454'],
    [
      "a research of another shape",
      JSON.stringify({ ...research, facts: [{ fact: "no source" }] }),
    ],
    ["a fact whose source is not a web address", withSource("javascript:alert(1)")],
  ])("treats %s as no research at all, never as facts", async (_case, content) => {
    await writeFile(join(directory, "745420653.json"), content);

    await expect(fileCache(directory).read("745420653")).resolves.toBeNull();
  });

  it.each(["../../secrets", "745420653/../x", ""])(
    "refuses %j as a company: only a SIREN ever names a file",
    async (siren) => {
      const cache = fileCache(directory);

      await expect(cache.read(siren)).rejects.toThrow();
      await expect(cache.write({ ...research, siren })).rejects.toThrow();
    },
  );
});

function withSource(sourceUrl: string): string {
  return JSON.stringify({ ...research, facts: [{ ...research.facts[0], sourceUrl }] });
}
