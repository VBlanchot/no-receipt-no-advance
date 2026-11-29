/**
 * What the demo page asks of the API, and the shape of what comes back. No rule lives here: a
 * request names a step, and the answer is the case as the API shows it.
 */
import type { demoCatalogue } from "@/agents/demo-cases";
import type { ApiRequest } from "@/app/api-client";
import type { caseView } from "@/infrastructure/case-view";

/** JSON has no bigint: on the wire every sompi amount of a case is a decimal string. */
type Wire<Value> = Value extends bigint
  ? string
  : Value extends readonly (infer Item)[]
    ? Wire<Item>[]
    : Value extends object
      ? { readonly [Key in keyof Value]: Wire<Value[Key]> }
      : Value;

/** A case as every case route answers it. */
export type CaseJson = Wire<ReturnType<typeof caseView>>;

/** A demo invoice as the catalogue lists it, before any decision exists. */
export type DemoInvoice = ReturnType<typeof demoCatalogue>["cases"][number];

/** What can be asked of a case that exists. */
export type CaseStep = "approve" | "reject" | "advance" | "repay" | "expire";

const CASES = "/api/cases";

/**
 * One operator runs the demo, so every human decision is signed with this label. The workflow
 * only keeps its HMAC (rule 4).
 */
const DEMO_APPROVER = "demo-operator";

/** The debtor of the demo pays the invoice in full: the amount is the one the case states. */
const STEP_BODIES: Record<CaseStep, (view: CaseJson) => object> = {
  approve: () => ({ approver: DEMO_APPROVER }),
  reject: () => ({ approver: DEMO_APPROVER }),
  advance: () => ({}),
  expire: () => ({}),
  repay: ({ invoice }) => ({ paidSompi: invoice.amount }),
};

/** Empties the demo data. The route refuses it on any ledger but the mock one. */
export function resetRequest(): ApiRequest {
  return { path: "/api/demo-data/reset", body: {} };
}

export function submitRequest(demoCase: string): ApiRequest {
  return { path: CASES, body: { demoCase } };
}

export function stepRequest(step: CaseStep, view: CaseJson): ApiRequest {
  return { path: `${CASES}/${view.id}/${step}`, body: STEP_BODIES[step](view) };
}
