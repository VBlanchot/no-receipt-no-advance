import { FinancingCase } from "@/domain/entities";
import { canonicalJson } from "@/financing-ledger/receipt";
import type { Database } from "@/infrastructure/database/database";
import { toJson } from "@/infrastructure/json";
import type { DecidedCase } from "@/workflows/decision";
import type { CaseStore } from "@/workflows/financing";

/** A stored case is read back through the domain schema: what does not parse is not a case. */
const StoredCase = FinancingCase.required({ receipt: true, inputs: true, proposal: true });

const SAVE_CASE = `INSERT INTO cases (id, status, body) VALUES (?, ?, ?)
  ON CONFLICT (id) DO UPDATE SET status = excluded.status, body = excluded.body`;
// A receipt is never edited, only chained: one already stored stays byte for byte as it was.
const SAVE_RECEIPT =
  "INSERT INTO receipts (case_id, seq, body) VALUES (?, ?, ?) ON CONFLICT DO NOTHING";

/**
 * The cases in the database: a case survives a restart, and every instance of an online deploy
 * finds the one another opened. The receipts of a case are its chain, oldest first.
 */
export class SqlCaseStore implements CaseStore {
  readonly #database: Database;

  constructor(database: Database) {
    this.#database = database;
  }

  async find(caseId: string): Promise<DecidedCase | undefined> {
    const [found, receipts] = await this.#database.batch(
      [
        { sql: "SELECT status, body FROM cases WHERE id = ?", args: [caseId] },
        { sql: "SELECT body FROM receipts WHERE case_id = ? ORDER BY seq", args: [caseId] },
      ],
      "read",
    );
    const row = found?.rows[0];
    if (row === undefined) {
      return undefined;
    }
    const chain: unknown[] = (receipts?.rows ?? []).map(({ body }) => JSON.parse(String(body)));
    return StoredCase.parse({
      ...JSON.parse(String(row["body"])),
      id: caseId,
      status: row["status"],
      receipt: chain.at(-1),
      previousReceipts: chain.slice(0, -1),
    });
  }

  /** The case and its new receipts in one transaction: no reader sees one without the other. */
  async save(financingCase: DecidedCase): Promise<void> {
    const { id, status, receipt, previousReceipts, ...body } = financingCase;
    const receipts = [...previousReceipts, receipt].map((one) => ({
      sql: SAVE_RECEIPT,
      args: [id, one.seq, canonicalJson(one)],
    }));
    await this.#database.batch(
      [{ sql: SAVE_CASE, args: [id, status, toJson(body)] }, ...receipts],
      "write",
    );
  }
}
