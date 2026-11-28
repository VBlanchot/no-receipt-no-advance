import { type CaseJson, stepRequest } from "@/app/demo/demo-api";
import { shareOf } from "@/app/demo/format";
import { ESCROWS, type LedgerMode, LEDGERS } from "@/app/demo/modes";
import { Actions, Amount, Fact, Mono, Tx } from "@/app/demo/ui";
import type { Demo } from "@/app/demo/use-demo-case";

/** Why a case that cannot be advanced shows no button: the reason, not an empty step. */
const NO_ADVANCE: Partial<Record<CaseJson["status"], string>> = {
  REFUSED:
    "No advance: the decision in force is a refusal, so no receipt grants one and nothing can be locked or paid.",
  PENDING_APPROVAL: "No advance yet: the decision waits for a human approval at step 3.",
};

/** Stated in the step itself, before and after the payment: which ledger, guarded how (rule 7). */
function Modes({ ledger }: { readonly ledger: CaseJson["ledger"] }) {
  return (
    <>
      <Fact label="Ledger" testId="advance-ledger">
        <Mono>
          {ledger.mode} ({LEDGERS[ledger.mode].gloss})
        </Mono>
      </Fact>
      <Fact label="Escrow mode" testId="advance-escrow-mode">
        <Mono>
          {ledger.escrowMode} ({ESCROWS[ledger.escrowMode].gloss})
        </Mono>
      </Fact>
    </>
  );
}

interface LockedProps {
  readonly escrow: NonNullable<CaseJson["escrow"]>;
  readonly ledger: LedgerMode;
}

/** The escrow address commits to the receipt: these funds can only leave on that decision. */
function Locked({ escrow, ledger }: LockedProps) {
  return (
    <>
      <Fact label="Escrow address" testId="escrow-address">
        <Mono>{escrow.address}</Mono>
      </Fact>
      <Fact label="Locked for the supplier">
        <Amount sompi={escrow.amount} />
      </Fact>
      <Fact label="Lock transaction">
        <Tx txid={escrow.lockTxid} ledger={ledger} />
      </Fact>
      <Fact label="Back to the financier after">
        <Mono>{escrow.deadline}</Mono>
      </Fact>
    </>
  );
}

interface PaidProps {
  readonly view: CaseJson;
  readonly txid: string;
}

function Paid({ view, txid }: PaidProps) {
  const { advanceSompi, supplierAddress } = view.decision;
  return (
    <>
      <Fact label="Advance paid" testId="advance-paid">
        <Amount sompi={advanceSompi} />, {shareOf(advanceSompi, view.invoice.amount)} of the invoice
      </Fact>
      <Fact label="Paid to">
        <Mono>{supplierAddress}</Mono>
      </Fact>
      <Fact label="Advance transaction" testId="advance-txid">
        <Tx txid={txid} ledger={view.ledger.mode} />
      </Fact>
    </>
  );
}

interface AdvanceStepProps {
  readonly view: CaseJson;
  readonly demo: Demo;
}

/** Lock, then release, in one request: the funds only exist at the address of the receipt. */
export function AdvanceStep({ view, demo }: AdvanceStepProps) {
  const { mode } = view.ledger;
  const refusedOrHeld = NO_ADVANCE[view.status];
  return (
    <>
      <dl>
        <Modes ledger={view.ledger} />
        {view.escrow !== null && <Locked escrow={view.escrow} ledger={mode} />}
        {view.txids.advance !== undefined && <Paid view={view} txid={view.txids.advance} />}
      </dl>
      {mode === "mock" && view.escrow !== null && (
        <p data-testid="simulated-ledger" className="mt-3 text-xs text-frozen">
          Simulated ledger, no chain transaction: these ids are computed locally and exist on no
          chain.
        </p>
      )}
      {refusedOrHeld !== undefined && (
        <p data-testid="no-advance" className="mt-4 text-sm text-refused">
          {refusedOrHeld}
        </p>
      )}
      {view.status === "APPROVED" && (
        <Actions
          demo={demo}
          buttons={[
            {
              action: "advance",
              label: "Lock the funds and pay the advance",
              request: stepRequest("advance", view),
            },
          ]}
        />
      )}
    </>
  );
}
