import { describe, expect, it } from "vitest";

import { sourcesHash } from "@/agents/research/sources-hash";
import { canonicalJson, sha256Hex } from "@/financing-ledger/receipt";

describe("sourcesHash", () => {
  const press = { sourceUrl: "https://www.example-presse.fr/a", date: "2026-11-28" };
  const gazette = { sourceUrl: "https://www.bodacc.fr/b", date: "2021-04-25" };

  it("is the SHA-256 of the canonical list of { url, date }, sorted by date then address", () => {
    const sorted = [
      { url: "https://www.bodacc.fr/b", date: "2021-04-25" },
      { url: "https://www.example-presse.fr/a", date: "2026-11-28" },
    ];

    expect(sourcesHash([press, gazette])).toBe(sha256Hex(canonicalJson(sorted)));
  });

  it("does not depend on the order of the sources, nor on how many facts cite one", () => {
    expect(sourcesHash([gazette, press])).toBe(sourcesHash([press, gazette]));
    expect(sourcesHash([press, gazette, press])).toBe(sourcesHash([press, gazette]));
  });

  it.each([
    ["an address", { ...press, sourceUrl: "https://www.example-presse.fr/b" }],
    ["a date", { ...press, date: "2026-11-29" }],
  ])("changes when %s changes", (_case, changed) => {
    expect(sourcesHash([changed, gazette])).not.toBe(sourcesHash([press, gazette]));
  });

  it("changes when a source is added or removed", () => {
    expect(sourcesHash([press])).not.toBe(sourcesHash([press, gazette]));
    expect(sourcesHash([])).not.toBe(sourcesHash([press]));
  });
});
