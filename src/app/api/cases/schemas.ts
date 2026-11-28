/** What the case routes read from a request. apiHandler validates each before a route runs. */
import { z } from "zod";

import { Invoice, Sompi } from "@/domain/entities";

const Text = z.string().trim().min(1);

/** The case id is the dynamic segment of the path. */
export const CaseParams = z.object({ id: Text });

/** Either an invoice with the text of its document, or the key of a demo case to submit as it is. */
export const Submission = z.union([
  z.object({ invoice: Invoice, documentText: Text }),
  z.object({ demoCase: Text }),
]);

/**
 * Who approves or rejects. A decision nobody signed is refused here: the workflow turns the name
 * into an HMAC reference, and never stores or logs it in clear (rule 4).
 */
export const HumanDecision = z.object({ approver: Text });

/** What the debtor paid, in sompi: a decimal string, never a JSON number (rule 2). */
export const Repayment = z.object({ paidSompi: Sompi });
