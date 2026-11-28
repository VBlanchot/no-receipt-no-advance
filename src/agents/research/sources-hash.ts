import type { ResearchFact } from "@/agents/research/types";
import { canonicalJson, sha256Hex } from "@/financing-ledger/receipt";

/** Code-unit order: the same everywhere, where a locale-aware sort would depend on the machine. */
function compareText(left: string, right: string): number {
  if (left === right) {
    return 0;
  }
  return left < right ? -1 : 1;
}

/**
 * SHA-256 of the canonical JSON list of the distinct { url, date } behind the facts, sorted by
 * date then by address. The receipt commits to it through its hashed inputs, so the sources of a
 * decision cannot be swapped afterwards, and anyone holding the facts can compute it again.
 */
export function sourcesHash(facts: readonly Pick<ResearchFact, "sourceUrl" | "date">[]): string {
  const distinct = new Map(
    facts.map(({ sourceUrl, date }) => {
      const source = { url: sourceUrl, date };
      return [canonicalJson(source), source] as const;
    }),
  );
  const sorted = [...distinct.values()].sort(
    (left, right) => compareText(left.date, right.date) || compareText(left.url, right.url),
  );
  return sha256Hex(canonicalJson(sorted));
}
