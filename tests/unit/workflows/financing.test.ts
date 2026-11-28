import { describe, expect, it } from "vitest";

import { Escrow, Invoice, type RiskAssessment } from "@/domain/entities";
import type { CaseStatus } from "@/domain/enums";
import { hmacRef } from "@/financing-ledger/receipt";
import type { FinancingLedger, TxRef } from "@/financing-ledger/types";
import { invoiceId } from "@/governance/double-financing";
import { GovernancePolicy } from "@/governance/policy";
import type { FinancingWorkflow } from "@/workflows/financing";

import { escrowJson, invoiceJson, policyJson } from "../../fixtures/batipro";
import {
  buildWorkflow,
  clockAt,
  DECIDED_AT,
  DOCUMENT_TEXT,
  HMAC_SECRET,
  refusal,
} from "../../fixtures/workflow";

const policy = GovernancePolicy.parse(policyJson);
const invoice = (patch: Record<string, string> = {}) => Invoice.parse({ ...invoiceJson, ...patch });
/** 20 000 KAS: its 90 % advance is above the approval threshold of the fixture. */
const LARGE = { amount: "2000000000000" };
/** The invoice is due on 2027-01-27: locked funds may go back once that day is over. */
const DEADLINE = "2027-01-28T00:00:00.000Z";
const APPROVER = "jeanne.martin@financier.example";
const TXIDS = { release: "a1".repeat(32), repay: "b2".repeat(32), expire: "c3".repeat(32) };

/** A ledger that judges nothing and records what the workflow asked of it, in order. */
function recordingLedger() {
  const calls: string[] = [];
  const node = { down: false };
  const record = (call: string, txid: string): TxRef => {
    if (node.down) {
      throw new Error("Kaspa node unreachable.");
    }
    calls.push(call);
    return { txid };
  };
  const ledger: FinancingLedger = {
    mode: "mock",
    escrowMode: "payload",
    lockFunds: async (receipt, deadline) => {
      calls.push(`lock seq ${receipt.seq} until ${deadline}`);
      return Escrow.parse({ ...escrowJson, amount: receipt.output.advanceSompi, deadline });
    },
    releaseAdvance: async (_escrow, receipt) => record(`release seq ${receipt.seq}`, TXIDS.release),
    repay: async (_escrow, split) =>
      record(`repay ${split.financierSompi} + ${split.supplierSompi}`, TXIDS.repay),
    expire: async (_escrow, receipt) => record(`expire seq ${receipt.seq}`, TXIDS.expire),
    readAnchor: async () => null,
    escrowAddress: () => escrowJson.address,
    readPayments: async () => null,
  };
  return { ledger, calls, node };
}

function world(assessment: Partial<RiskAssessment> = {}) {
  const clock = clockAt(DECIDED_AT);
  const recording = recordingLedger();
  const built = buildWorkflow({ ledger: recording.ledger, policy, now: clock.now, assessment });
  return { clock, ...recording, ...built };
}

/** A world whose only case was driven to the given status. */
async function caseIn(status: CaseStatus) {
  const refusedByModel = status === "REFUSED";
  const w = world(refusedByModel ? { decision: "refuse" } : {});
  const large = status === "PENDING_APPROVAL";
  const { id } = await w.workflow.submit(invoice(large ? LARGE : {}), DOCUMENT_TEXT);
  if (status === "ADVANCED" || status === "REPAID") {
    await w.workflow.advance(id);
  }
  if (status === "REPAID") {
    await w.workflow.repay(id, 1_000_000_000_000n);
  }
  if (status === "EXPIRED") {
    await lockWithoutRelease(w, id);
    w.clock.at = new Date(DEADLINE);
    await w.workflow.expire(id);
  }
  return { ...w, id };
}

/** The funds are locked, then the node goes down for the release: the advance is not paid. */
async function lockWithoutRelease(w: ReturnType<typeof world>, id: string) {
  w.node.down = true;
  await expect(w.workflow.advance(id)).rejects.toThrow("Kaspa node unreachable.");
  w.node.down = false;
}

const ACTIONS = {
  approve: (workflow: FinancingWorkflow, id: string) => workflow.approve(id, APPROVER),
  reject: (workflow: FinancingWorkflow, id: string) => workflow.reject(id, APPROVER),
  advance: (workflow: FinancingWorkflow, id: string) => workflow.advance(id),
  repay: (workflow: FinancingWorkflow, id: string) => workflow.repay(id, 1_000_000_000_000n),
  expire: (workflow: FinancingWorkflow, id: string) => workflow.expire(id),
};
type Action = keyof typeof ACTIONS;
const ALL_ACTIONS = Object.keys(ACTIONS) as Action[];

const LEGAL: Record<string, Action[]> = {
  PENDING_APPROVAL: ["approve", "reject"],
  APPROVED: ["advance", "expire"],
  ADVANCED: ["repay"],
};
const STATUSES: CaseStatus[] = [
  "PENDING_APPROVAL",
  "APPROVED",
  "REFUSED",
  "ADVANCED",
  "REPAID",
  "EXPIRED",
];
const ILLEGAL = STATUSES.flatMap((status) =>
  ALL_ACTIONS.filter((action) => !LEGAL[status]?.includes(action)).map(
    (action): [Action, CaseStatus] => [action, status],
  ),
);

describe("FinancingWorkflow.submit", () => {
  it("stores the decided case under a random handle and gives it back", async () => {
    const { workflow, cases } = world();

    const submitted = await workflow.submit(invoice(), DOCUMENT_TEXT);

    expect(submitted.id).toBe("case-0101010101010101");
    expect(submitted).toMatchObject({ status: "APPROVED", invoice: invoice(), txids: {} });
    expect(submitted.receipt.timestamp).toBe(DECIDED_AT);
    expect(workflow.getCase(submitted.id)).toBe(submitted);
    expect(workflow.findCase(submitted.id)).toBe(submitted);
    expect([...cases.keys()]).toEqual([submitted.id]);
  });

  it("hands the invoice and its document to the risk agent, once", async () => {
    const { workflow, agent } = world();

    await workflow.submit(invoice(), DOCUMENT_TEXT);

    expect(agent.asked).toEqual([{ invoice: invoice(), documentText: DOCUMENT_TEXT }]);
  });

  it("names the client by a keyed reference of the invoice id, and draws a salt", async () => {
    const { workflow } = world();

    const { receipt, inputs } = await workflow.submit(invoice(), DOCUMENT_TEXT);

    expect(receipt.clientRef).toBe(hmacRef(HMAC_SECRET, invoiceId(invoice())));
    expect(inputs.salt).toBe("02".repeat(16));
  });

  it("refuses the same invoice a second time, without paying for a second model call", async () => {
    const { workflow, agent, cases } = world();
    await workflow.submit(invoice(), DOCUMENT_TEXT);
    const resubmitted = invoice({ amount: "500000000000", dueDate: "2027-03-31" });

    await expect(workflow.submit(resubmitted, DOCUMENT_TEXT)).rejects.toMatchObject(
      refusal("DOUBLE_FINANCING"),
    );
    expect(agent.asked).toHaveLength(1);
    expect(cases.size).toBe(1);
  });

  it("opens one case when the same invoice is submitted twice at the same time", async () => {
    const { workflow, cases } = world();

    const results = await Promise.allSettled([
      workflow.submit(invoice(), DOCUMENT_TEXT),
      workflow.submit(invoice(), DOCUMENT_TEXT),
    ]);

    expect(results.map((result) => result.status)).toEqual(["fulfilled", "rejected"]);
    expect(results[1]).toMatchObject({ reason: refusal("DOUBLE_FINANCING") });
    expect(cases.size).toBe(1);
  });

  it("opens no case when the risk agent fails, and lets the invoice be submitted again", async () => {
    const { workflow, agent, cases } = world();
    agent.down = true;

    await expect(workflow.submit(invoice(), DOCUMENT_TEXT)).rejects.toThrow(
      "Model provider unreachable.",
    );
    expect(cases.size).toBe(0);

    agent.down = false;
    await expect(workflow.submit(invoice(), DOCUMENT_TEXT)).resolves.toMatchObject({
      status: "APPROVED",
    });
  });

  it("keeps a refused invoice registered: it cannot be resubmitted for a better answer", async () => {
    const { workflow } = world({ decision: "refuse" });
    const refused = await workflow.submit(invoice(), DOCUMENT_TEXT);

    expect(refused.status).toBe("REFUSED");
    await expect(workflow.submit(invoice(), DOCUMENT_TEXT)).rejects.toMatchObject(
      refusal("DOUBLE_FINANCING"),
    );
  });
});

describe("FinancingWorkflow, refused transitions", () => {
  it.each(ILLEGAL)("refuses to %s a case that is %s", async (action, status) => {
    const { workflow, id, calls } = await caseIn(status);
    const before = { stored: workflow.getCase(id), calls: [...calls] };

    await expect(ACTIONS[action](workflow, id)).rejects.toMatchObject({
      ...refusal("INVALID_TRANSITION"),
      message: expect.stringContaining(`it is ${status}`),
    });
    expect(workflow.getCase(id)).toBe(before.stored);
    expect(calls).toEqual(before.calls);
  });

  it.each(ALL_ACTIONS)("refuses to %s a case that does not exist", async (action) => {
    const { workflow, calls } = world();

    await expect(ACTIONS[action](workflow, "case-unknown")).rejects.toMatchObject({
      ...refusal("CASE_NOT_FOUND"),
      message: "Case case-unknown does not exist.",
    });
    expect(calls).toEqual([]);
  });

  it("refuses to read an unknown case, and finds none when only asked whether it exists", () => {
    expect(world().workflow.findCase("case-unknown")).toBeUndefined();
    expect(() => world().workflow.getCase("case-unknown")).toThrow(
      expect.objectContaining(refusal("CASE_NOT_FOUND")),
    );
  });
});

describe("FinancingWorkflow.approve and reject", () => {
  it("approves a pending case with a second receipt naming the approver by HMAC only", async () => {
    const { workflow, id } = await caseIn("PENDING_APPROVAL");

    const approved = await workflow.approve(id, APPROVER);

    expect(approved.status).toBe("APPROVED");
    expect(approved.receipt.seq).toBe(2);
    expect(approved.receipt.output.governanceReasons.at(-1)).toBe(
      `Approved by a human approver, ${hmacRef(HMAC_SECRET, APPROVER)}.`,
    );
    expect(JSON.stringify(approved.receipt)).not.toContain("jeanne");
    expect(workflow.getCase(id)).toBe(approved);
  });

  it("rejects a pending case with a second receipt that advances nothing", async () => {
    const { workflow, id } = await caseIn("PENDING_APPROVAL");

    const rejected = await workflow.reject(id, APPROVER);

    expect(rejected.status).toBe("REFUSED");
    expect(rejected.receipt).toMatchObject({ seq: 2, output: { advanceSompi: "0" } });
  });
});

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

    expect(w.workflow.getCase(w.id)).toMatchObject({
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
    const { financierSompi, supplierSompi } = workflow.getCase(id).repayment ?? {};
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
    expect(workflow.getCase(id).status).toBe("ADVANCED");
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
