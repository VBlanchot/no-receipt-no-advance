// What every test of /verify starts from: a paid case on the mock ledger, the records the checks
// read, and the eight checks by name.
import { MockLedger } from "@/financing-ledger/mock/mock-ledger";
import { CURRENT_POLICY } from "@/governance/policy";
import type { Check, Records } from "@/workflows/verification";

import { demoCase } from "./composition";
import { buildWorkflow, clockAt, DECIDED_AT, DOCUMENT_TEXT } from "./workflow";
import { memoryMockBook } from "./database";

export const CHECK_NAMES = [
  "receipt-schema",
  "receipt-hash",
  "chain-link",
  "anchor",
  "anchor-date",
  "escrow-address",
  "escrow-funded",
  "advance-paid",
];
export const ALL_KEPT = Object.fromEntries(CHECK_NAMES.map((name) => [name, true]));
export const ALL_BROKEN = Object.fromEntries(CHECK_NAMES.map((name) => [name, false]));

export const verdicts = (checks: Check[]) =>
  Object.fromEntries(checks.map(({ name, ok }) => [name, ok]));
export const detailOf = (checks: Check[], name: string) =>
  checks.find((one) => one.name === name)?.detail ?? "";

/** The mock ledger and a workflow on it, with the records /verify reads. */
export async function world() {
  const clock = clockAt(DECIDED_AT);
  const ledger = new MockLedger(clock.now, await memoryMockBook());
  const { workflow } = await buildWorkflow({ ledger, policy: CURRENT_POLICY, now: clock.now });
  const records: Records = { ledger, findCase: (caseId) => workflow.findCase(caseId) };
  return { workflow, ledger, records };
}

/** The nominal invoice, decided and paid: 9 KAS advanced on 10. */
export async function advancedCase() {
  const made = await world();
  const { id } = await made.workflow.submit(demoCase("nominal").invoice, DOCUMENT_TEXT);
  const advanced = await made.workflow.advance(id);
  return { ...made, advanced, receipt: advanced.receipt };
}

/** The same records, seen through a ledger the test changes. */
export function recordsWith(records: Records, ledger: Partial<Records["ledger"]>): Records {
  return {
    ...records,
    ledger: {
      mode: records.ledger.mode,
      readAnchor: (txid) => records.ledger.readAnchor(txid),
      escrowAddress: (receipt, deadline) => records.ledger.escrowAddress(receipt, deadline),
      readPayments: (txid) => records.ledger.readPayments(txid),
      ...ledger,
    },
  };
}
