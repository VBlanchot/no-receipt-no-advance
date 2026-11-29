// Replays every demo case through the risk agent on every model that can really be asked: the
// priced models of each provider whose API key is in the environment, and the chat models of a
// local Ollama. It measures decision, score, proposed rate, whether the model reported the
// injections governance's screen finds, tokens, cost and duration, and writes
// docs/model-comparison.md from those measures.
//
//   npm run compare:models
//
// With no key and no local chat model it says so and writes nothing: the file only ever holds
// measured figures. This script is the thin, networked end; what it runs is in
// src/agents/comparison/ and is tested offline. No key is ever printed.
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import "./src-alias.mjs";

const { compareModels } = await import("../src/agents/comparison/compare.ts");
const { fileCache } = await import("../src/agents/research/research-cache.ts");
const { researchCompany } = await import("../src/agents/research/research.ts");
const { loadEnv } = await import("../src/infrastructure/config/env.ts");

const REPORT_FILE = fileURLToPath(new URL("../docs/model-comparison.md", import.meta.url));

/** @param {string} line */
const say = (line) => process.stdout.write(`${line}\n`);
const clock = () => new Date();
// The research recorded by `npm run research:warm` is reused; a company that is missing or older
// than a day is researched again, which takes minutes when the web layer answers.
const researchDeps = { fetchImpl: fetch, env: loadEnv(), clock, cache: fileCache() };

const report = await compareModels({
  source: process.env,
  fetchFn: fetch,
  research: (siren) => researchCompany(researchDeps, siren),
  clock,
  say,
});

if (report === null) {
  say("docs/model-comparison.md was not written: it only holds measured figures.");
  process.exitCode = 1;
} else {
  writeFileSync(REPORT_FILE, report);
  say("Measured comparison written to docs/model-comparison.md.");
}
