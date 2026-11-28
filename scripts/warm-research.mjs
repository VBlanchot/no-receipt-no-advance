// Pre-records the research of the demo companies into the cache (.data/research, git-ignored), so
// the demo shows sourced facts at once instead of waiting minutes for a web search. This script is
// the only place of the repository that reaches the research sources for real: the tests replay
// captured replies. A company whose research is less than 24 hours old is left as it is.
import "./src-alias.mjs";

const { DEMO_CASES } = await import("../src/agents/demo-cases.ts");
const { fileCache } = await import("../src/agents/research/research-cache.ts");
const { researchCompany } = await import("../src/agents/research/research.ts");
const { loadEnv } = await import("../src/infrastructure/config/env.ts");

const deps = { fetchImpl: fetch, env: loadEnv(), clock: () => new Date(), cache: fileCache() };
/** Every company a demo invoice names, once: public legal entities, by their SIREN. */
const demoSirens = new Set(
  DEMO_CASES.flatMap(({ invoice }) => [invoice.supplierSiren, invoice.debtorSiren]),
);

// One company after the other: Vane serves one search at a time.
for (const siren of demoSirens) {
  const { mode, facts, failures } = await researchCompany(deps, siren);
  const failed = failures.map(({ layer, failure }) => `${layer} (${failure.reason})`).join(", ");
  const outcome = failed === "" ? "recorded" : `NOT recorded, failed: ${failed}`;
  process.stdout.write(`${siren}: ${mode}, ${facts.length} facts, ${outcome}\n`);
}
