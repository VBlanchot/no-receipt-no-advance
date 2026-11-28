// Pre-records the research of the demo companies into the cache (.data/research, git-ignored), so
// the demo shows sourced facts at once instead of waiting minutes for a web search. This script is
// the only place of the repository that reaches the research sources for real: the tests replay
// captured replies. A company whose research is less than 24 hours old is left as it is.
import { registerHooks } from "node:module";

/** Public legal entities: the supplier, a sound debtor, and a debtor under collective proceedings. */
const DEMO_COMPANIES = [
  ["745420653", "LEON GROSSE"],
  ["552037806", "VINCI"],
  ["345086177", "CAMAIEU INTERNATIONAL"],
];

// The sources import each other through the "@/" alias of tsconfig.json, which Node does not read.
const SRC = new URL("../src/", import.meta.url);
registerHooks({
  resolve(specifier, context, nextResolve) {
    const target = specifier.startsWith("@/")
      ? new URL(`${specifier.slice(2)}.ts`, SRC).href
      : specifier;
    return nextResolve(target, context);
  },
});

const { fileCache } = await import("../src/agents/research/research-cache.ts");
const { researchCompany } = await import("../src/agents/research/research.ts");
const { loadEnv } = await import("../src/infrastructure/config/env.ts");

const deps = { fetchImpl: fetch, env: loadEnv(), clock: () => new Date(), cache: fileCache() };

// One company after the other: Vane serves one search at a time.
for (const [siren, name] of DEMO_COMPANIES) {
  const { mode, facts, failures } = await researchCompany(deps, siren);
  const failed = failures.map(({ layer, failure }) => `${layer} (${failure.reason})`).join(", ");
  const outcome = failed === "" ? "recorded" : `NOT recorded, failed: ${failed}`;
  process.stdout.write(`${siren} ${name}: ${mode}, ${facts.length} facts, ${outcome}\n`);
}
