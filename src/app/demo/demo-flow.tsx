"use client";

import Link from "next/link";
import type { ReactNode } from "react";

import { CasePicker } from "@/app/demo/case-picker";
import type { CaseJson, DemoInvoice } from "@/app/demo/demo-api";
import { ModeBar } from "@/app/demo/mode-bar";
import type { LedgerMode } from "@/app/demo/modes";
import { AdvanceStep } from "@/app/demo/steps/advance-step";
import { DecisionStep } from "@/app/demo/steps/decision-step";
import { GovernanceStep } from "@/app/demo/steps/governance-step";
import { InvoiceStep } from "@/app/demo/steps/invoice-step";
import { ReceiptStep } from "@/app/demo/steps/receipt-step";
import { SettlementStep } from "@/app/demo/steps/settlement-step";
import { Step } from "@/app/demo/ui";
import { type Demo, useDemoCase } from "@/app/demo/use-demo-case";

interface StepsProps {
  readonly chosen: DemoInvoice | undefined;
  readonly disclaimer: string;
  readonly demo: Demo;
}

interface DecidedProps {
  readonly view: CaseJson;
  readonly demo: Demo;
}

/** The steps one decision fills at once: the API answers a submission with all of them. */
const DECIDED_STEPS: readonly {
  readonly number: number;
  readonly title: string;
  readonly Body: (props: DecidedProps) => ReactNode;
}[] = [
  { number: 2, title: "AI decision: a proposal", Body: DecisionStep },
  { number: 3, title: "Governance: what the code allows", Body: GovernanceStep },
  { number: 4, title: "Decision receipt", Body: ReceiptStep },
  { number: 5, title: "Advance: lock, then release", Body: AdvanceStep },
];

/** The six steps, always listed: a step fills in when the case reaches it, never before. */
function Steps({ chosen, disclaimer, demo }: StepsProps) {
  const { view } = demo;
  const settling = view?.status === "ADVANCED" || view?.status === "REPAID" ? view : null;
  return (
    <div className="mt-10">
      <Step number={1} title="Invoice" waiting="Pick one of the demo invoices above.">
        {chosen && <InvoiceStep chosen={chosen} disclaimer={disclaimer} demo={demo} />}
      </Step>
      {DECIDED_STEPS.map(({ number, title, Body }) => (
        <Step
          key={number}
          number={number}
          title={title}
          waiting="Appears once the AI was asked for a decision."
        >
          {view && <Body view={view} demo={demo} />}
        </Step>
      ))}
      <Step
        number={6}
        title="Repayment or expiry"
        waiting="Appears once the advance was paid to the supplier."
      >
        {settling && <SettlementStep view={settling} demo={demo} />}
      </Step>
    </div>
  );
}

interface DemoFlowProps {
  /** Handed over by the server component: see docs/adr/0003-demo-auth.md. */
  readonly apiToken: string;
  readonly ledger: LedgerMode;
  readonly network: string;
  readonly catalogue: { readonly disclaimer: string; readonly cases: readonly DemoInvoice[] };
}

export function DemoFlow({ apiToken, ledger, network, catalogue }: DemoFlowProps) {
  const demo = useDemoCase(apiToken);
  const chosen = catalogue.cases.find(({ key }) => key === demo.picked);
  return (
    <main className="mx-auto max-w-5xl px-6 pb-24">
      <header className="pt-10 pb-6">
        <Link href="/" className="font-mono text-xs text-muted underline underline-offset-4">
          No receipt, no advance
        </Link>
        <h1 className="mt-3 text-3xl font-bold">Guided demo</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted">
          One invoice, from the document to the repayment. The AI proposes, the code decides, and no
          fund moves without the receipt of that decision.
        </p>
      </header>
      <ModeBar ledger={ledger} network={network} view={demo.view} />
      <h2 className="mt-8 mb-3 text-xs tracking-widest text-muted uppercase">
        Pick a demo invoice
      </h2>
      <CasePicker
        cases={catalogue.cases}
        picked={demo.picked}
        locked={demo.busy !== null}
        onPick={demo.pick}
      />
      <Steps chosen={chosen} disclaimer={catalogue.disclaimer} demo={demo} />
    </main>
  );
}
