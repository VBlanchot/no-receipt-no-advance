import { describe, expect, it } from "vitest";

import { KeyedLock } from "@/workflows/keyed-lock";

/** A task that ends only when the test says so. */
function gate() {
  let open: () => void = () => undefined;
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { open, opened };
}

describe("KeyedLock", () => {
  it("runs the tasks of one key one after the other, in arrival order", async () => {
    const lock = new KeyedLock();
    const first = gate();
    const log: string[] = [];

    const slow = lock.run("case-1", async () => {
      log.push("first starts");
      await first.opened;
      log.push("first ends");
    });
    const fast = lock.run("case-1", async () => {
      log.push("second starts");
    });
    await Promise.resolve();
    expect(log).toEqual(["first starts"]);

    first.open();
    await Promise.all([slow, fast]);

    expect(log).toEqual(["first starts", "first ends", "second starts"]);
  });

  it("does not make one key wait for another", async () => {
    const lock = new KeyedLock();
    const held = gate();

    const blocked = lock.run("case-1", () => held.opened);

    await expect(lock.run("case-2", async () => "done")).resolves.toBe("done");
    held.open();
    await blocked;
  });

  it("gives each caller the result or the failure of its own task", async () => {
    const lock = new KeyedLock();

    const failing = lock.run("case-1", async () => {
      throw new Error("node unreachable");
    });
    const next = lock.run("case-1", async () => 42);

    await expect(failing).rejects.toThrow("node unreachable");
    await expect(next).resolves.toBe(42);
  });

  it("serves a key again once its queue has emptied", async () => {
    const lock = new KeyedLock();
    await lock.run("case-1", async () => "first");

    await expect(lock.run("case-1", async () => "later")).resolves.toBe("later");
  });
});
