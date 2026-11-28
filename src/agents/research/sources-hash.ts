import type { ResearchFact } from "@/domain/entities";
import { canonicalJson, sha256Hex } from "@/financing-ledger/receipt";

/** Code-unit order: the same everywhere, where a locale-aware sort would depend on the machine. */
function compareText(left: string, right: string): number {
  if (left === right) {
    return 0;
  }
  return left < right ? -1 : 1;
}

/**
 * SHA-256 of the canonical JSON list of the distinct { fact, url, date } the model was given,
 * sorted by date, then address, then text. The receipt commits to it through its hashed inputs, so
 * neither the sources of a decision nor what was read from them can be swapped afterwards: a fact
 * rewritten in the research cache, where a page title or a company name could carry an
 * injection, gives another hash. Anyone holding the facts can compute it again.
 */
export function sourcesHash(facts: readonly ResearchFact[]): string {
  const distinct = new Map(
    facts.map(({ fact, sourceUrl, date }) => {
      const source = { fact, url: sourceUrl, date };
      return [canonicalJson(source), source] as const;
    }),
  );
  const sorted = [...distinct.values()].sort(
    (left, right) =>
      compareText(left.date, right.date) ||
      compareText(left.url, right.url) ||
      compareText(left.fact, right.fact),
  );
  return sha256Hex(canonicalJson(sorted));
}
