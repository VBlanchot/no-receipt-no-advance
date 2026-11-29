import { apiHandler } from "@/infrastructure/api-handler";
import { resetDemoData } from "@/infrastructure/composition/financing-service";

/** Empties the demo data on the mock ledger, so the demo invoices can be walked through again. */
export const POST = apiHandler({}, resetDemoData);
