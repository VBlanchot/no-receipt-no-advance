import { describe, expect, it } from "vitest";

import { firstDeadlineAt } from "../../../../scripts/flow/onchain.mjs";

const NOW_MS = Date.parse("2026-11-28T12:30:00.400Z");
/** A nominal clock: ten per second from a score read at noon, like the ledger's own conversion. */
const NOON = { ms: Date.parse("2026-11-28T12:00:00Z"), score: 635_000_000n };
const daaOf = (deadline: string) =>
  NOON.score + (BigInt(Date.parse(deadline) - NOON.ms) * 10n) / 1000n;

describe("firstDeadlineAt", () => {
  it("is the next whole second when the chain runs at the nominal rate", () => {
    const deadline = firstDeadlineAt(daaOf("2026-11-28T12:30:00Z"), NOW_MS, daaOf);

    expect(deadline).toBe("2026-11-28T12:30:01.000Z");
  });

  it("moves later when the chain is ahead of the nominal clock, so the score is still to come", () => {
    // The chain is 200 s ahead of what the conversion gives for "now", and 180 s are wanted.
    const chainScore = daaOf("2026-11-28T12:33:20Z");
    const target = chainScore + 1_800n;

    const deadline = firstDeadlineAt(target, NOW_MS, daaOf);

    expect(daaOf(deadline)).toBeGreaterThanOrEqual(target);
    // Never further than one step past the score asked for.
    expect(daaOf(deadline) - target).toBeLessThan(100n);
    expect(Date.parse(deadline) - NOW_MS).toBeGreaterThan(380_000 - 10_000);
  });

  it("gives up instead of looping when no deadline within a day reaches the score", () => {
    expect(() => firstDeadlineAt(NOON.score + 900_000_000n, NOW_MS, daaOf)).toThrow(
      /No deadline within a day reaches DAA score 1535000000/,
    );
  });
});
