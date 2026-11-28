import type { Escrow, Invoice } from "@/domain/entities";
import type { CaseStatus } from "@/domain/enums";
import { Refusal } from "@/domain/refusal";
import { hmacRef, newSalt } from "@/financing-ledger/receipt";
import { isBeforeDeadline } from "@/financing-ledger/spend-rules";
import type { FinancingLedger } from "@/financing-ledger/types";
import type { InvoiceRegistry } from "@/governance/double-financing";
import type { GovernancePolicy } from "@/governance/policy";
import { splitRepayment } from "@/governance/repayment";
import {
  type AssessRisk,
  decideByHuman,
  type DecidedCase,
  type HumanVerdict,
  openCase,
} from "@/workflows/decision";
import { KeyedLock } from "@/workflows/keyed-lock";

/**
 * Where decided cases are kept, receipts included. The workflow reads a case and writes it back
 * under its lock, one step at a time, so a store only has to keep the last version it was given.
 */
export interface CaseStore {
  find(caseId: string): Promise<DecidedCase | undefined>;
  save(financingCase: DecidedCase): Promise<void>;
}

/**
 * Everything the workflow needs comes from whoever composes the application: no global instance,
 * so two tests never share a ledger, a registry or a case. Time and randomness are injected too,
 * so a flow replays exactly.
 */
export interface FinancingDeps {
  readonly ledger: FinancingLedger;
  readonly policy: GovernancePolicy;
  readonly assess: AssessRisk;
  readonly registry: InvoiceRegistry;
  readonly cases: CaseStore;
  /** Keys every reference to a client or an approver (see hmacRef). */
  readonly hmacSecret: string;
  readonly now: () => Date;
  readonly random: (size: number) => Uint8Array;
}

type Action = HumanVerdict | "advance" | "repay" | "expire";

/** The one status each action starts from. Anything else is an illegal transition. */
const NEEDED_STATUS: Record<Action, CaseStatus> = {
  approve: "PENDING_APPROVAL",
  reject: "PENDING_APPROVAL",
  advance: "APPROVED",
  repay: "ADVANCED",
  // Funds that were locked but never released: once the advance is paid nothing is left to expire.
  expire: "APPROVED",
};

const CASE_ID_BYTES = 8;
const DAY_MS = 86_400_000;

/**
 * A random handle, not an id derived from the invoice: the case id is published in the receipt,
 * and one computed from public SIRENs would say who is financed.
 */
function newCaseId(random: FinancingDeps["random"]): string {
  return `case-${Buffer.from(random(CASE_ID_BYTES)).toString("hex")}`;
}

/**
 * The debtor may pay until the end of the due date, so funds locked for an advance can only go
 * back to the financier once that day is over, in UTC.
 */
function escrowDeadline(invoice: Invoice): string {
  return new Date(Date.parse(invoice.dueDate) + DAY_MS).toISOString();
}

function lockedEscrow(financingCase: DecidedCase): Escrow {
  if (financingCase.escrow === undefined) {
    throw new Refusal("INVALID_TRANSITION", `Case ${financingCase.id} has no funds locked.`);
  }
  return financingCase.escrow;
}

/** invoice → decision → (human approval) → advance → repayment or expiry. */
export class FinancingWorkflow {
  private readonly deps: FinancingDeps;
  private readonly lock = new KeyedLock();

  constructor(deps: FinancingDeps) {
    this.deps = deps;
  }

  /**
   * The invoice is registered before the model is asked, so two simultaneous submissions cannot
   * both pass, and a duplicate costs no model call. The decision is final for the invoice, even a
   * refusal: resubmitting cannot draw a better answer from the model.
   */
  async submit(invoice: Invoice, documentText: string): Promise<DecidedCase> {
    const { registry, assess, policy, hmacSecret, random, now } = this.deps;
    const invoiceRef = await registry.register(invoice);
    try {
      const opinion = await assess({ invoice, documentText });
      return this.save(
        openCase({
          id: newCaseId(random),
          invoice,
          documentText,
          opinion,
          policy,
          clientRef: hmacRef(hmacSecret, invoiceRef),
          salt: newSalt(random),
          timestamp: now().toISOString(),
        }),
      );
    } catch (error) {
      // No case was opened, so this was not a decision: the invoice stays financeable.
      await registry.release(invoiceRef);
      throw error;
    }
  }

  /**
   * For a case id that comes from outside, as on a receipt someone asks to verify: there, an
   * unknown case is an answer to give, not a refusal.
   */
  findCase(caseId: string): Promise<DecidedCase | undefined> {
    return this.deps.cases.find(caseId);
  }

  async getCase(caseId: string): Promise<DecidedCase> {
    const found = await this.findCase(caseId);
    if (found === undefined) {
      throw new Refusal("CASE_NOT_FOUND", `Case ${caseId} does not exist.`);
    }
    return found;
  }

  approve(caseId: string, approver: string): Promise<DecidedCase> {
    return this.decide(caseId, "approve", approver);
  }

  reject(caseId: string, approver: string): Promise<DecidedCase> {
    return this.decide(caseId, "reject", approver);
  }

  /**
   * Lock, then release. The escrow is recorded as soon as the funds are locked: if the release
   * fails, the case stays APPROVED with its escrow, so a retry releases the same funds instead of
   * locking twice, and after the deadline they can still go back to the financier.
   */
  advance(caseId: string): Promise<DecidedCase> {
    return this.step(caseId, "advance", async (approved) => {
      const escrow = approved.escrow ?? (await this.lockFunds(approved));
      const { txid } = await this.deps.ledger.releaseAdvance(escrow, approved.receipt);
      return {
        ...approved,
        status: "ADVANCED",
        escrow,
        txids: { ...approved.txids, advance: txid },
      };
    });
  }

  /** The split is governance's: the financier's advance and fee first, the supplier the balance. */
  repay(caseId: string, paidSompi: bigint): Promise<DecidedCase> {
    return this.step(caseId, "repay", async (advanced) => {
      const escrow = lockedEscrow(advanced);
      const split = splitRepayment(
        { invoiceSompi: advanced.invoice.amount, advanceSompi: escrow.amount, paidSompi },
        this.deps.policy,
      );
      const { txid } = await this.deps.ledger.repay(escrow, split);
      return {
        ...advanced,
        status: "REPAID",
        repayment: split,
        txids: { ...advanced.txids, repayment: txid },
      };
    });
  }

  /** The ledger stays the judge of the deadline; asking it early would only fail without a code. */
  expire(caseId: string): Promise<DecidedCase> {
    return this.step(caseId, "expire", async (approved) => {
      const escrow = lockedEscrow(approved);
      if (isBeforeDeadline(escrow, this.deps.now())) {
        throw new Refusal(
          "INVALID_TRANSITION",
          `Cannot expire case ${caseId} before its deadline, ${escrow.deadline}.`,
        );
      }
      const { txid } = await this.deps.ledger.expire(escrow, approved.receipt);
      return { ...approved, status: "EXPIRED", txids: { ...approved.txids, expiry: txid } };
    });
  }

  private decide(caseId: string, verdict: HumanVerdict, approver: string): Promise<DecidedCase> {
    const { hmacSecret, now } = this.deps;
    return this.step(caseId, verdict, async (pending) =>
      decideByHuman(pending, {
        verdict,
        approverRef: hmacRef(hmacSecret, approver),
        timestamp: now().toISOString(),
      }),
    );
  }

  private async lockFunds(approved: DecidedCase): Promise<Escrow> {
    const deadline = escrowDeadline(approved.invoice);
    const escrow = await this.deps.ledger.lockFunds(approved.receipt, deadline);
    await this.save({ ...approved, escrow });
    return escrow;
  }

  /**
   * Every transition goes through here, one at a time per case: the status is read under the
   * lock, so a second request finds the case already moved and is refused instead of repeating
   * the step.
   */
  private step(
    caseId: string,
    action: Action,
    change: (current: DecidedCase) => Promise<DecidedCase>,
  ): Promise<DecidedCase> {
    return this.lock.run(caseId, async () => {
      const current = await this.getCase(caseId);
      const needed = NEEDED_STATUS[action];
      if (current.status !== needed) {
        throw new Refusal(
          "INVALID_TRANSITION",
          `Cannot ${action} case ${caseId}: it is ${current.status}, not ${needed}.`,
        );
      }
      return this.save(await change(current));
    });
  }

  private async save(financingCase: DecidedCase): Promise<DecidedCase> {
    await this.deps.cases.save(financingCase);
    return financingCase;
  }
}
