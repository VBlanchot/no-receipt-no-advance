import { describe, expect, it } from "vitest";

import {
  caseIn,
  DEADLINE,
  lockWithoutRelease,
  TXIDS,
  APPROVER,
} from "../../fixtures/financing-world";
import { refusal } from "../../fixtures/workflow";

describe("FinancingWorkflow.advance", () => {
  it("locks the funds until the end of the due date, then releases them on the receipt", async () => {
    const { workflow, id, calls } = await caseIn("APPROVED");

    const advanced = await workflow.advance(id);

    expect(calls).toEqual([`lock seq 1 until ${DEADLINE}`, "release seq 1"]);
    expect(advanced.status).toBe("ADVANCED");
    expect(advanced.escrow).toMatchObject({ amount: 900_000_000_000n, deadline: DEADLINE });
    expect(advanced.txids).toEqual({ advance: TXIDS.release });
  });

  it("advances on the approval receipt once a human approved", async () => {
    const { workflow, id, calls } = await caseIn("PENDING_APPROVAL");
    await workflow.approve(id, APPROVER);

    const advanced = await workflow.advance(id);

    expect(calls).toEqual([`lock seq 2 until ${DEADLINE}`, "release seq 2"]);
    expect(advanced.escrow?.amount).toBe(1_800_000_000_000n);
  });

  it("keeps the escrow when the release fails, and releases the same funds on a retry", async () => {
    const w = await caseIn("APPROVED");
    await lockWithoutRelease(w, w.id);

    expect(await w.workflow.getCase(w.id)).toMatchObject({
      status: "APPROVED",
      escrow: { deadline: DEADLINE },
      txids: {},
    });

    const advanced = await w.workflow.advance(w.id);

    expect(w.calls).toEqual([`lock seq 1 until ${DEADLINE}`, "release seq 1"]);
    expect(advanced.status).toBe("ADVANCED");
  });

  it("locks and pays once when two advances are asked at the same time", async () => {
    const { workflow, id, calls } = await caseIn("APPROVED");

    const results = await Promise.allSettled([workflow.advance(id), workflow.advance(id)]);

    expect(results.map((result) => result.status)).toEqual(["fulfilled", "rejected"]);
    expect(results[1]).toMatchObject({ reason: refusal("INVALID_TRANSITION") });
    expect(calls).toEqual([`lock seq 1 until ${DEADLINE}`, "release seq 1"]);
  });
});

describe("FinancingWorkflow.repay", () => {
  it("pays the split governance computes: advance and fee, then the balance", async () => {
    const { workflow, id, calls } = await caseIn("ADVANCED");

    const repaid = await workflow.repay(id, 1_000_000_000_000n);

    expect(calls.at(-1)).toBe("repay 920000000000 + 80000000000");
    expect(repaid.status).toBe("REPAID");
    expect(repaid.txids).toEqual({ advance: TXIDS.release, repayment: TXIDS.repay });
    // Kept with the case: the transaction alone need not say who received what.
    const { financierSompi, supplierSompi } = (await workflow.getCase(id)).repayment ?? {};
    expect([financierSompi, supplierSompi]).toEqual([920_000_000_000n, 80_000_000_000n]);
  });

  it("refuses a payment that does not cover the financier, and pays nothing", async () => {
    const { workflow, id, calls } = await caseIn("ADVANCED");

    await expect(workflow.repay(id, 919_999_999_999n)).rejects.toMatchObject({
      ...refusal("GOVERNANCE_REFUSED"),
      message:
        "Repayment refused: 919999999999 sompi paid, 920000000000 sompi owed to the financier.",
    });
    expect(calls).toHaveLength(2);
    expect((await workflow.getCase(id)).status).toBe("ADVANCED");
  });
});

describe("FinancingWorkflow.expire", () => {
  it("has nothing to expire while no funds are locked", async () => {
    const { workflow, id, calls } = await caseIn("APPROVED");

    await expect(workflow.expire(id)).rejects.toMatchObject({
      ...refusal("INVALID_TRANSITION"),
      message: `Case ${id} has no funds locked.`,
    });
    expect(calls).toEqual([]);
  });

  it("refuses to expire locked funds before the deadline, without asking the ledger", async () => {
    const w = await caseIn("APPROVED");
    await lockWithoutRelease(w, w.id);
    w.clock.at = new Date(Date.parse(DEADLINE) - 1);

    await expect(w.workflow.expire(w.id)).rejects.toMatchObject({
      ...refusal("INVALID_TRANSITION"),
      message: `Cannot expire case ${w.id} before its deadline, ${DEADLINE}.`,
    });
    expect(w.calls).toEqual([`lock seq 1 until ${DEADLINE}`]);
  });

  it("expires locked funds from the deadline on", async () => {
    const w = await caseIn("APPROVED");
    await lockWithoutRelease(w, w.id);
    w.clock.at = new Date(DEADLINE);

    const expired = await w.workflow.expire(w.id);

    expect(w.calls.at(-1)).toBe("expire seq 1");
    expect(expired.status).toBe("EXPIRED");
    expect(expired.txids).toEqual({ expiry: TXIDS.expire });
  });
});
