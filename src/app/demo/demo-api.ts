/**
 * How the demo page talks to the API: the same routes as any client, with the bearer token the
 * server component handed over (docs/adr/0003-demo-auth.md). No rule lives here: a request names
 * a step, and the answer is the case as the API shows it, or the reason it refused.
 */
import { z } from "zod";

import type { demoCatalogue } from "@/agents/demo-cases";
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

export interface CaseRequest {
  readonly path: string;
  readonly body: object;
}

export type CaseAnswer =
  { readonly ok: true; readonly view: CaseJson } | { readonly ok: false; readonly message: string };

interface Api {
  readonly fetchImpl: typeof fetch;
  readonly token: string;
}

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

/** The single error format of the API. Its message is written to be shown. */
const Refusal = z.object({ error: z.object({ message: z.string() }) });

export function submitRequest(demoCase: string): CaseRequest {
  return { path: CASES, body: { demoCase } };
}

export function stepRequest(step: CaseStep, view: CaseJson): CaseRequest {
  return { path: `${CASES}/${view.id}/${step}`, body: STEP_BODIES[step](view) };
}

/** A failure that is not a refusal of the API (a proxy page, a crash) still gets a sentence. */
async function refusalOf(response: Response): Promise<string> {
  const body: unknown = await response.json().catch(() => undefined);
  const refusal = Refusal.safeParse(body);
  return refusal.success
    ? refusal.data.error.message
    : `The server gave an unreadable answer (HTTP ${response.status}).`;
}

/**
 * Never throws: a refusal is part of the demo (an early expiry, a second advance), so it comes
 * back as an answer to show, like a case. A success is read as the case view without a second
 * schema: it comes from our own route, whose answer type is the one imported above.
 */
export async function askCase(
  { fetchImpl, token }: Api,
  request: CaseRequest,
): Promise<CaseAnswer> {
  try {
    const response = await fetchImpl(request.path, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify(request.body),
    });
    return response.ok
      ? { ok: true, view: (await response.json()) as CaseJson }
      : { ok: false, message: await refusalOf(response) };
  } catch {
    return { ok: false, message: "The server did not answer." };
  }
}
