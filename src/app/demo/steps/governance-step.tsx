import type { ReactNode } from "react";

import { type CaseJson, stepRequest } from "@/app/demo/demo-api";
import { kas, percent, shareOf } from "@/app/demo/format";
import { Actions, Amount, Chip, Mono } from "@/app/demo/ui";
import type { Demo } from "@/app/demo/use-demo-case";
import { bpsOf } from "@/governance/bps";

interface RuleProps {
  readonly rule: string;
  readonly proposed: ReactNode;
  readonly allowed: ReactNode;
}

const CELL = "border-b border-line/60 py-2 pr-4 align-top";

function Rule({ rule, proposed, allowed }: RuleProps) {
  return (
    <tr>
      <th scope="row" className={`${CELL} text-left font-normal text-muted`}>
        {rule}
      </th>
      <td className={CELL}>{proposed}</td>
      <td className={CELL}>{allowed}</td>
    </tr>
  );
}

/**
 * What the model's rate would pay, for the comparison only: the amount that counts is the one
 * governance set, read from the decision. Same arithmetic as governance, by the same function.
 */
function proposedAdvance({ invoice, proposal }: CaseJson): string {
  return bpsOf(BigInt(invoice.amount), proposal.advanceRateBps).toString();
}

/** Every band is listed as the policy holds it: the page reads the rule, it does not apply it. */
function scoreBands({ governance }: CaseJson): string {
  return governance.scoreBands
    .map(({ minScore, rateBps }) => `${percent(rateBps)} from ${minScore}`)
    .join(", ");
}

function usualAddress({ governance }: CaseJson): ReactNode {
  return governance.usualSupplierAddress === null ? (
    "The supplier is not on the whitelist."
  ) : (
    <Mono>{governance.usualSupplierAddress}</Mono>
  );
}

/** The model's side on the left, the code's on the right: where they differ, the code wins. */
function Comparison({ view }: { readonly view: CaseJson }) {
  const { invoice, proposal, governance, decision } = view;
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="text-left text-xs tracking-widest text-muted uppercase">
          <th className="pb-2 font-normal">Rule</th>
          <th className="pb-2 font-normal">The AI or the invoice asks</th>
          <th className="pb-2 font-normal">The code allows</th>
        </tr>
      </thead>
      <tbody>
        <Rule
          rule="Advance rate"
          proposed={<span data-testid="proposed-rate">{percent(proposal.advanceRateBps)}</span>}
          allowed={
            <span data-testid="rate-cap">at most {percent(governance.advanceRateCapBps)}</span>
          }
        />
        <Rule
          rule="Rate the score earns"
          proposed={`score ${proposal.score}`}
          allowed={<span data-testid="score-bands">{scoreBands(view)}, none below</span>}
        />
        <Rule
          rule="Advance"
          proposed={<Amount sompi={proposedAdvance(view)} />}
          allowed={
            <span data-testid="granted-advance">
              <Amount sompi={decision.advanceSompi} />,{" "}
              {shareOf(decision.advanceSompi, invoice.amount)} of the invoice
            </span>
          }
        />
        <Rule
          rule="Cap per invoice"
          proposed="none"
          allowed={`at most ${kas(governance.invoiceCapSompi)}`}
        />
        <Rule
          rule="Human approval"
          proposed="none"
          allowed={`required above ${kas(governance.approvalThresholdSompi)}`}
        />
        <Rule
          rule="Payment address"
          proposed={<Mono>{invoice.supplierAddress}</Mono>}
          allowed={<span data-testid="usual-address">{usualAddress(view)}</span>}
        />
      </tbody>
    </table>
  );
}

interface GovernanceStepProps {
  readonly view: CaseJson;
  readonly demo: Demo;
}

/**
 * The rules are code, never a prompt (rule 1): the decision and its reasons are the ones the
 * receipt carries. A case held for a human waits here, and only a human moves it.
 */
export function GovernanceStep({ view, demo }: GovernanceStepProps) {
  const refused = view.decision.decision === "refuse";
  return (
    <>
      <Comparison view={view} />
      <p className="mt-5 flex flex-wrap items-center gap-3">
        <Chip
          testId="governed-decision"
          label="Decision in force"
          value={view.decision.decision}
          tone={refused ? "refused" : "neutral"}
        />
        <span className="text-xs text-muted">
          policy v{view.governance.version}, written in the receipt by its hash
        </span>
      </p>
      <h3 className="mt-4 text-xs tracking-widest text-muted uppercase">
        Reasons of the code, the only ones that decide
      </h3>
      <ul data-testid="decision-reasons" className="mt-2 list-inside list-disc space-y-1 text-sm">
        {view.decision.governanceReasons.map((reason) => (
          <li key={reason}>{reason}</li>
        ))}
      </ul>
      {view.status === "PENDING_APPROVAL" && (
        <Actions
          demo={demo}
          buttons={[
            {
              action: "approve",
              label: "Approve as a human",
              request: stepRequest("approve", view),
            },
            { action: "reject", label: "Reject", request: stepRequest("reject", view) },
          ]}
        />
      )}
    </>
  );
}
