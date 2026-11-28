import { type CaseJson, stepRequest } from "@/app/demo/demo-api";
import { kas, percent } from "@/app/demo/format";
import { Actions, Amount, Fact, Tx } from "@/app/demo/ui";
import type { Demo } from "@/app/demo/use-demo-case";

interface SplitProps {
  readonly view: CaseJson;
  readonly repayment: NonNullable<CaseJson["repayment"]>;
}

/** The two parts sum to what the debtor paid, to the sompi: nothing is rounded away. */
function Split({ view, repayment }: SplitProps) {
  const { advanceSompi } = view.decision;
  const fee = percent(view.governance.financierFeeBps);
  return (
    <dl>
      <Fact label="Financier receives" testId="split-financier">
        <Amount sompi={repayment.financierSompi} />, its advance of {kas(advanceSompi)} and a fee of{" "}
        {fee} of the invoice
      </Fact>
      <Fact label="Supplier receives" testId="split-supplier">
        <Amount sompi={repayment.supplierSompi} />, the balance
      </Fact>
      {view.txids.repayment !== undefined && (
        <Fact label="Repayment transaction">
          <Tx txid={view.txids.repayment} ledger={view.ledger.mode} />
        </Fact>
      )}
    </dl>
  );
}

interface SettlementStepProps {
  readonly view: CaseJson;
  readonly demo: Demo;
}

/**
 * The two ways a case ends. The page asks, the API answers: an expiry it refuses is shown with
 * its reason, like every refusal.
 */
export function SettlementStep({ view, demo }: SettlementStepProps) {
  return (
    <>
      {view.repayment !== null && <Split view={view} repayment={view.repayment} />}
      <p className="mt-3 text-xs text-muted">
        The split is computed by governance, in code: the financier first, the supplier the balance.
        Expiry only returns funds that are still locked once the deadline has passed.
      </p>
      {view.ledger.mode === "kaspa" && (
        <p data-testid="repayment-off-chain" className="mt-2 text-xs text-muted">
          On the Kaspa ledger the debtor pays the financier off chain. The repayment transaction is
          the financier&apos;s wallet sending the supplier its balance: no script enforces the
          split.
        </p>
      )}
      {view.status === "ADVANCED" && (
        <Actions
          demo={demo}
          buttons={[
            {
              action: "repay",
              label: `The debtor pays the invoice (${kas(view.invoice.amount)})`,
              request: stepRequest("repay", view),
            },
            {
              action: "expire",
              label: "Try to expire the escrow now",
              request: stepRequest("expire", view),
            },
          ]}
        />
      )}
    </>
  );
}
