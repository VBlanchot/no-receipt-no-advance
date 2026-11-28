// The steps of a case, each through its route, so a lifecycle test reads like the demo.
import { POST as advanceRoute } from "@/app/api/cases/[id]/advance/route";
import { POST as approveRoute } from "@/app/api/cases/[id]/approve/route";
import { POST as expireRoute } from "@/app/api/cases/[id]/expire/route";
import { POST as rejectRoute } from "@/app/api/cases/[id]/reject/route";
import { POST as repayRoute } from "@/app/api/cases/[id]/repay/route";
import { GET as readRoute } from "@/app/api/cases/[id]/route";
import { POST as submitRoute } from "@/app/api/cases/route";

import { call } from "./api";

/** A person, to check that a name never leaves in clear. */
export const APPROVER = "jeanne.martin@financier.example";
export const UNKNOWN_CASE = "case-0000000000000000";

export const submit = (demoCase: string) => call(submitRoute, { body: { demoCase } });
export const read = (id: string) => call(readRoute, { method: "GET", params: { id } });
export const approve = (id: string, approver: unknown = APPROVER) =>
  call(approveRoute, { params: { id }, body: { approver } });
export const reject = (id: string, approver: unknown = APPROVER) =>
  call(rejectRoute, { params: { id }, body: { approver } });
export const advance = (id: string) => call(advanceRoute, { params: { id } });
export const repay = (id: string, paidSompi: unknown) =>
  call(repayRoute, { params: { id }, body: { paidSompi } });
export const expire = (id: string) => call(expireRoute, { params: { id } });

/** A demo case right after its decision: the id every later step needs. */
export async function decided(demoCase: string): Promise<string> {
  return (await submit(demoCase)).body.id;
}

/** A demo case whose advance was paid. */
export async function advanced(demoCase: string): Promise<string> {
  const id = await decided(demoCase);
  await advance(id);
  return id;
}
