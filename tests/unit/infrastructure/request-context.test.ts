import { describe, expect, it } from "vitest";

import { currentCorrelationId, runWithCorrelationId } from "@/infrastructure/request-context";

/** Lets every other pending task run first, the way a database or a model call would. */
function nextTurn(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

describe("request context", () => {
  it("has no correlation id outside a request", () => {
    expect(currentCorrelationId()).toBeUndefined();
  });

  it("gives the correlation id to the code it runs and returns its result", () => {
    const seen = runWithCorrelationId("req-1", () => currentCorrelationId());

    expect(seen).toBe("req-1");
    expect(currentCorrelationId()).toBeUndefined();
  });

  it("keeps the correlation id across awaits", async () => {
    const seen = await runWithCorrelationId("req-2", async () => {
      await nextTurn();
      return currentCorrelationId();
    });

    expect(seen).toBe("req-2");
  });

  it("never mixes two requests that overlap", async () => {
    const request = (id: string) =>
      runWithCorrelationId(id, async () => {
        await nextTurn();
        return currentCorrelationId();
      });

    expect(await Promise.all([request("req-a"), request("req-b")])).toEqual(["req-a", "req-b"]);
  });
});
