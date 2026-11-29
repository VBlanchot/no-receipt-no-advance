"use client";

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
import {
  advanceHeadline,
  aiHeadline,
  receiptHeadline,
  rulesHeadline,
  settlementHeadline,
} from "@/app/demo/headlines";
import { type Demo, useDemoCase } from "@/app/demo/use-demo-case";
import { PageHeader } from "@/app/page-header";

interface StepsProps {
  readonly chosen: DemoInvoice | undefined;
  readonly disclaimer: string;
  readonly demo: Demo;
}

interface DecidedProps {
  readonly view: CaseJson;
  readonly demo: Demo;
}

/**
 * The steps one decision fills at once: the API answers a submission with all of them. Each title
 * says who acts, so the page reads as a story before it reads as a trace.
 */
const DECIDED_STEPS: readonly {
  readonly number: number;
  readonly title: string;
  readonly headline: (view: CaseJson) => string;
  readonly Body: (props: DecidedProps) => ReactNode;
}[] = [
  { number: 2, title: "The AI gives its opinion", headline: aiHeadline, Body: DecisionStep },
  { number: 3, title: "The rules decide", headline: rulesHeadline, Body: GovernanceStep },
  {
    number: 4,
    title: "The decision is sealed in a receipt",
    headline: receiptHeadline,
    Body: ReceiptStep,
  },
  {
    number: 5,
    title: "Kaspa locks and pays the advance",
    headline: advanceHeadline,
    Body: AdvanceStep,
  },
];

/** The six steps, always listed: a step fills in when the case reaches it, never before. */
function Steps({ chosen, disclaimer, demo }: StepsProps) {
  const { view } = demo;
  const settling = view?.status === "ADVANCED" || view?.status === "REPAID" ? view : null;
  return (
    <div className="mt-10">
      <Step
        number={1}
        title="The supplier submits an invoice"
        waiting="Pick one of the demo invoices above."
      >
        {chosen && <InvoiceStep chosen={chosen} disclaimer={disclaimer} demo={demo} />}
      </Step>
      {DECIDED_STEPS.map(({ number, title, headline, Body }) => (
        <Step
          key={number}
          number={number}
          title={title}
          headline={view ? headline(view) : undefined}
          waiting="Appears once the AI was asked for a decision."
        >
          {view && <Body view={view} demo={demo} />}
        </Step>
      ))}
      <Step
        number={6}
        title="The debtor pays, or the deadline passes"
        headline={settling ? settlementHeadline(settling) : undefined}
        waiting="Appears once the advance was paid to the supplier."
      >
        {settling && <SettlementStep view={settling} demo={demo} />}
      </Step>
    </div>
  );
}

/**
 * Each invoice can be financed once (double-financing rule), so a second walk through the demo
 * needs the data emptied. Offered on the mock ledger only, where nothing real is forgotten.
 */
function ResetButton({ demo }: { readonly demo: Demo }) {
  return (
    <div className="flex items-center gap-3">
      {demo.refusal?.action === "reset" && (
        <p role="alert" className="text-sm text-refused">
          {demo.refusal.message}
        </p>
      )}
      <button
        type="button"
        data-testid="reset-demo"
        disabled={demo.busy !== null}
        onClick={demo.resetData}
        className="rounded-md border border-line px-3 py-1.5 text-sm text-muted hover:border-muted hover:text-text disabled:opacity-40"
      >
        {demo.busy === "reset" ? "Resetting…" : "Reset demo data"}
      </button>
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
      <PageHeader title="Guided demo">
        You are <strong>BatiPro</strong>, a construction SME. GrandGroupe will pay your invoice in
        60 days, but you need the cash now. A financier advances 90 % today: an AI gives its
        opinion, the rules decide, and Kaspa only releases the money for the exact amount and the
        right company.
      </PageHeader>
      <ModeBar ledger={ledger} network={network} view={demo.view} />
      <div className="mt-8 mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xs tracking-widest text-muted uppercase">Pick a demo invoice</h2>
        {ledger === "mock" && <ResetButton demo={demo} />}
      </div>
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
