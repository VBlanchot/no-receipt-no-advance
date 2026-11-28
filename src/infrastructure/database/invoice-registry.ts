import { Refusal } from "@/domain/refusal";
import { invoiceId, type InvoiceKey, type InvoiceRegistry } from "@/governance/double-financing";
import type { Database } from "@/infrastructure/database/database";

/**
 * The registry in the database: it outlives the process, so a restart cannot finance an invoice
 * a second time, and every instance of an online deploy reads the same one.
 */
export class SqlInvoiceRegistry implements InvoiceRegistry {
  readonly #database: Database;

  constructor(database: Database) {
    this.#database = database;
  }

  /**
   * One statement checks and records: the primary key lets one insert through and the other
   * changes no row, however close together they come.
   */
  async register(invoice: InvoiceKey): Promise<string> {
    const id = invoiceId(invoice);
    const { rowsAffected } = await this.#database.execute({
      sql: "INSERT INTO invoices (id) VALUES (?) ON CONFLICT DO NOTHING",
      args: [id],
    });
    if (rowsAffected === 0) {
      throw new Refusal(
        "DOUBLE_FINANCING",
        `Double financing refused: invoice ${id} is already registered.`,
      );
    }
    return id;
  }

  async release(id: string): Promise<void> {
    await this.#database.execute({ sql: "DELETE FROM invoices WHERE id = ?", args: [id] });
  }
}
