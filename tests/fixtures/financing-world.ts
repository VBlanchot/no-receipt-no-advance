// One workflow over a ledger that judges nothing and records what it was asked, driven to any
// status: what the unit tests of the workflow start from.
import { expect } from "vitest";

import { Escrow, Invoice, type RiskAssessment } from "@/domain/entities";
import type { CaseStatus } from "@/domain/enums";
import type { FinancingLedger, TxRef } from "@/financing-ledger/types";
import { GovernancePolicy } from "@/governance/policy";

import { escrowJson, invoiceJson, policyJson } from "./batipro";
import { buildWorkflow, clockAt, DECIDED_AT, DOCUMENT_TEXT } from "./workflow";

export const policy = GovernancePolicy.parse(policyJson);
export const invoice = (patch: Record<string, string> = {}) =>
  Invoice.parse({ ...invoiceJson, ...patch });
/** 20 000 KAS: its 90 % advance is above the approval threshold of the fixture. */
export const LARGE = { amount: "2000000000000" };
/** The invoice is due on 2027-01-27: locked funds may go back once that day is over. */
export const DEADLINE = "2027-01-28T00:00:00.000Z";
export const APPROVER = "jeanne.martin@financier.example";
export const TXIDS = { release: "a1".repeat(32), repay: "b2".repeat(32), expire: "c3".repeat(32) };

/** A ledger that judges nothing and records what the workflow asked of it, in order. */
export function recordingLedger() {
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

export async function world(assessment: Partial<RiskAssessment> = {}) {
  const clock = clockAt(DECIDED_AT);
  const recording = recordingLedger();
  const built = await buildWorkflow({
    ledger: recording.ledger,
    policy,
    now: clock.now,
    assessment,
  });
  return { clock, ...recording, ...built };
}

/** A world whose only case was driven to the given status. */
export async function caseIn(status: CaseStatus) {
  const refusedByModel = status === "REFUSED";
  const w = await world(refusedByModel ? { decision: "refuse" } : {});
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
export async function lockWithoutRelease(w: Awaited<ReturnType<typeof world>>, id: string) {
  w.node.down = true;
  await expect(w.workflow.advance(id)).rejects.toThrow("Kaspa node unreachable.");
  w.node.down = false;
}
