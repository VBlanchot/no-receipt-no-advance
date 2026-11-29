import { z } from "zod";

import { Balance, Escrow, TestnetAddress } from "@/domain/entities";
import {
  type Account,
  EscrowState,
  type MockBook,
  type MockTransaction,
} from "@/financing-ledger/mock/mock-ledger";
import type { Database } from "@/infrastructure/database/database";
import { toJson } from "@/infrastructure/json";

/** A payment as it is stored: the supplier's share of a repayment may be zero. */
const Payments = z.array(z.object({ to: TestnetAddress, sompi: Balance }));

const SAVE_ESCROW = `INSERT INTO mock_escrows (address, state, escrow) VALUES (?, 'locked', ?)
  ON CONFLICT DO NOTHING`;
// A txid is the hash of what the transaction does: the same one twice is the same transaction.
const SAVE_TRANSACTION = `INSERT INTO mock_transactions (txid, payments, payload, at)
  VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING`;

function saveTransaction(txid: string, transaction: MockTransaction) {
  const { payments, payload, at } = transaction;
  return { sql: SAVE_TRANSACTION, args: [txid, toJson(payments), payload, at] };
}

/** The mock ledger's book in the database: what the offline demo locked survives a restart. */
export class SqlMockBook implements MockBook {
  readonly #database: Database;

  constructor(database: Database) {
    this.#database = database;
  }

  /** The address is the primary key: of two locks on one receipt, the second funds nothing. */
  async fund(escrow: Escrow, lock: MockTransaction): Promise<boolean> {
    const [funded] = await this.#database.batch(
      [
        { sql: SAVE_ESCROW, args: [escrow.address, toJson(escrow)] },
        saveTransaction(escrow.lockTxid, lock),
      ],
      "write",
    );
    return funded?.rowsAffected === 1;
  }

  async account(address: string): Promise<Account | undefined> {
    const { rows } = await this.#database.execute({
      sql: "SELECT state, escrow FROM mock_escrows WHERE address = ?",
      args: [address],
    });
    const row = rows[0];
    return (
      row && {
        escrow: Escrow.parse(JSON.parse(String(row["escrow"]))),
        state: EscrowState.parse(row["state"]),
      }
    );
  }

  async settle(
    address: string,
    state: Account["state"],
    txid: string,
    spent: MockTransaction,
  ): Promise<void> {
    await this.#database.batch(
      [
        { sql: "UPDATE mock_escrows SET state = ? WHERE address = ?", args: [state, address] },
        saveTransaction(txid, spent),
      ],
      "write",
    );
  }

  async transaction(txid: string): Promise<MockTransaction | undefined> {
    const { rows } = await this.#database.execute({
      sql: "SELECT payments, payload, at FROM mock_transactions WHERE txid = ?",
      args: [txid],
    });
    const row = rows[0];
    return (
      row && {
        payments: Payments.parse(JSON.parse(String(row["payments"]))),
        payload: String(row["payload"]),
        at: String(row["at"]),
      }
    );
  }
}
