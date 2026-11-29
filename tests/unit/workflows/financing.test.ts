import { describe, expect, it } from "vitest";

import type { CaseStatus } from "@/domain/enums";
import { hmacRef } from "@/financing-ledger/receipt";
import { invoiceId } from "@/governance/double-financing";
import type { FinancingWorkflow } from "@/workflows/financing";

import { APPROVER, caseIn, invoice, world } from "../../fixtures/financing-world";
import { DECIDED_AT, DOCUMENT_TEXT, HMAC_SECRET, refusal } from "../../fixtures/workflow";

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
    const { workflow, storedCases } = await world();

    const submitted = await workflow.submit(invoice(), DOCUMENT_TEXT);

    expect(submitted.id).toBe("case-0101010101010101");
    expect(submitted).toMatchObject({ status: "APPROVED", invoice: invoice(), txids: {} });
    expect(submitted.receipt.timestamp).toBe(DECIDED_AT);
    expect(await workflow.getCase(submitted.id)).toEqual(submitted);
    expect(await workflow.findCase(submitted.id)).toEqual(submitted);
    expect(await storedCases()).toEqual([submitted.id]);
  });

  it("hands the invoice and its document to the risk agent, once", async () => {
    const { workflow, agent } = await world();

    await workflow.submit(invoice(), DOCUMENT_TEXT);

    expect(agent.asked).toEqual([{ invoice: invoice(), documentText: DOCUMENT_TEXT }]);
  });

  it("names the client by a keyed reference of the invoice id, and draws a salt", async () => {
    const { workflow } = await world();

    const { receipt, inputs } = await workflow.submit(invoice(), DOCUMENT_TEXT);

    expect(receipt.clientRef).toBe(hmacRef(HMAC_SECRET, invoiceId(invoice())));
    expect(inputs.salt).toBe("02".repeat(16));
  });

  it("refuses the same invoice a second time, without paying for a second model call", async () => {
    const { workflow, agent, storedCases } = await world();
    await workflow.submit(invoice(), DOCUMENT_TEXT);
    const resubmitted = invoice({ amount: "500000000000", dueDate: "2027-03-31" });

    await expect(workflow.submit(resubmitted, DOCUMENT_TEXT)).rejects.toMatchObject(
      refusal("DOUBLE_FINANCING"),
    );
    expect(agent.asked).toHaveLength(1);
    expect(await storedCases()).toHaveLength(1);
  });

  it("opens one case when the same invoice is submitted twice at the same time", async () => {
    const { workflow, storedCases } = await world();

    const results = await Promise.allSettled([
      workflow.submit(invoice(), DOCUMENT_TEXT),
      workflow.submit(invoice(), DOCUMENT_TEXT),
    ]);

    expect(results.map((result) => result.status)).toEqual(["fulfilled", "rejected"]);
    expect(results[1]).toMatchObject({ reason: refusal("DOUBLE_FINANCING") });
    expect(await storedCases()).toHaveLength(1);
  });

  it("opens no case when the risk agent fails, and lets the invoice be submitted again", async () => {
    const { workflow, agent, storedCases } = await world();
    agent.down = true;

    await expect(workflow.submit(invoice(), DOCUMENT_TEXT)).rejects.toThrow(
      "Model provider unreachable.",
    );
    expect(await storedCases()).toEqual([]);

    agent.down = false;
    await expect(workflow.submit(invoice(), DOCUMENT_TEXT)).resolves.toMatchObject({
      status: "APPROVED",
    });
  });

  it("keeps a refused invoice registered: it cannot be resubmitted for a better answer", async () => {
    const { workflow } = await world({ decision: "refuse" });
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
    const before = { stored: await workflow.getCase(id), calls: [...calls] };

    await expect(ACTIONS[action](workflow, id)).rejects.toMatchObject({
      ...refusal("INVALID_TRANSITION"),
      message: expect.stringContaining(`it is ${status}`),
    });
    expect(await workflow.getCase(id)).toEqual(before.stored);
    expect(calls).toEqual(before.calls);
  });

  it.each(ALL_ACTIONS)("refuses to %s a case that does not exist", async (action) => {
    const { workflow, calls } = await world();

    await expect(ACTIONS[action](workflow, "case-unknown")).rejects.toMatchObject({
      ...refusal("CASE_NOT_FOUND"),
      message: "Case case-unknown does not exist.",
    });
    expect(calls).toEqual([]);
  });

  it("refuses to read an unknown case, and finds none when only asked whether it exists", async () => {
    const { workflow } = await world();

    expect(await workflow.findCase("case-unknown")).toBeUndefined();
    await expect(workflow.getCase("case-unknown")).rejects.toMatchObject(refusal("CASE_NOT_FOUND"));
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
    expect(await workflow.getCase(id)).toEqual(approved);
  });

  it("rejects a pending case with a second receipt that advances nothing", async () => {
    const { workflow, id } = await caseIn("PENDING_APPROVAL");

    const rejected = await workflow.reject(id, APPROVER);

    expect(rejected.status).toBe("REFUSED");
    expect(rejected.receipt).toMatchObject({ seq: 2, output: { advanceSompi: "0" } });
  });
});
