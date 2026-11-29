import type { Invoice } from "@/domain/entities";
import { canonicalJson, sha256Hex } from "@/financing-ledger/receipt";

/** What identifies an invoice (see Invoice): the amount, the date and the address do not. */
export type InvoiceKey = Pick<Invoice, "supplierSiren" | "number" | "debtorSiren">;

/**
 * invoiceId = SHA-256(JCS({ debtorSiren, number, supplierSiren })). JSON quotes and escapes each
 * field, so "ab" + "c" and "a" + "bc" never share a preimage, and the keys tell supplier from
 * debtor. No salt, or the same invoice would get two ids and pass twice. Accepted trade-off:
 * SIRENs are public, so the id can be brute-forced back to the invoice; it is unique, not secret.
 */
export function invoiceId(invoice: InvoiceKey): string {
  return sha256Hex(
    canonicalJson({
      supplierSiren: invoice.supplierSiren,
      number: invoice.number,
      debtorSiren: invoice.debtorSiren,
    }),
  );
}

/**
 * Every invoice that entered a case, built by whoever composes the application: no global
 * instance, so two tests or two tenants never share a registry.
 */
export interface InvoiceRegistry {
  /**
   * Checks and records in one call, so no caller can finance between the two. Refuses with
   * DOUBLE_FINANCING an invoice already registered, and returns its invoiceId otherwise.
   */
  register(invoice: InvoiceKey): Promise<string>;
  /**
   * For a registration whose case never opened (the risk model was unreachable): without this, a
   * passing outage would lock an honest invoice out for good. An invoice that got a decision,
   * even a refusal, is never released: it cannot be submitted again to draw a better answer.
   */
  release(id: string): Promise<void>;
}
