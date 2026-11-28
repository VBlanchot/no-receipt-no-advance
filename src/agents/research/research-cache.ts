import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { z } from "zod";

import { ResearchFact, Siren } from "@/agents/research/types";

/**
 * What is kept about one company. It is read back from a file anyone can edit, so it goes through
 * this schema like any other outside input. `queriedAt` is when the sources were really asked.
 */
const CachedResearch = z.object({
  siren: Siren,
  queriedAt: z.iso.datetime(),
  facts: z.array(ResearchFact),
  untrustedSummary: z.string().nullable(),
});
type CachedResearch = z.infer<typeof CachedResearch>;

/** The orchestrator decides what is fresh: a cache only keeps the last research of a company. */
export interface ResearchCache {
  read(siren: string): Promise<CachedResearch | null>;
  write(research: CachedResearch): Promise<void>;
}

/** For tests, and for a process that needs nothing to survive it. */
export function memoryCache(): ResearchCache {
  const researches = new Map<string, CachedResearch>();
  return {
    read: async (siren) => researches.get(siren) ?? null,
    write: async (research) => {
      researches.set(research.siren, research);
    },
  };
}

/**
 * One JSON file per company under the git-ignored `.data/`, so the research recorded before a demo
 * survives a restart and two companies never write the same file. The SIREN is checked before it
 * names a file: nothing else can reach the disk. A file that cannot be read is a miss, not a crash:
 * the sources are simply asked again.
 */
export function fileCache(directory = ".data/research"): ResearchCache {
  const fileOf = (siren: string) => join(directory, `${Siren.parse(siren)}.json`);
  return {
    async read(siren) {
      const file = fileOf(siren);
      try {
        return CachedResearch.parse(JSON.parse(await readFile(file, "utf8")));
      } catch {
        return null;
      }
    },
    async write(research) {
      const file = fileOf(research.siren);
      await mkdir(directory, { recursive: true });
      await writeFile(file, JSON.stringify(research, null, 2));
    },
  };
}
