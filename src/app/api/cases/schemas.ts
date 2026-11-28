/** What the case routes read from a request. apiHandler validates each before a route runs. */
import { z } from "zod";

import { Invoice } from "@/domain/entities";

const Text = z.string().trim().min(1);

/** The case id is the dynamic segment of the path. */
export const CaseParams = z.object({ id: Text });

/** Either an invoice with the text of its document, or the key of a demo case to submit as it is. */
export const Submission = z.union([
  z.object({ invoice: Invoice, documentText: Text }),
  z.object({ demoCase: Text }),
]);
