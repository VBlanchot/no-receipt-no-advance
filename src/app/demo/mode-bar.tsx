import type { ReactNode } from "react";

import type { CaseJson } from "@/app/demo/demo-api";
import { usd } from "@/app/demo/format";
import { ESCROWS, LEDGERS, type LedgerMode, SOURCES } from "@/app/demo/modes";
import { Chip } from "@/app/demo/ui";

interface LedgerChipProps {
  readonly mode: LedgerMode;
  readonly network: string;
}

/** The ledger by its name, by what it really is, and by its network: one wording on every page. */
export function LedgerChip({ mode, network }: LedgerChipProps) {
  return (
    <Chip
      testId="ledger-mode"
      label="Ledger"
      value={`${mode} · ${LEDGERS[mode].gloss} · ${network}`}
      tone={LEDGERS[mode].tone}
    />
  );
}

export function EscrowChip({ mode }: { readonly mode: CaseJson["ledger"]["escrowMode"] }) {
  return (
    <Chip
      testId="escrow-mode"
      label="Escrow"
      value={`${mode} · ${ESCROWS[mode].gloss}`}
      tone={ESCROWS[mode].tone}
    />
  );
}

interface StickyBarProps {
  readonly label: string;
  readonly children: ReactNode;
}

/** Stays at the top of the window: whatever the page shows below, its modes are in sight. */
export function StickyBar({ label, children }: StickyBarProps) {
  return (
    <aside
      aria-label={label}
      className="sticky top-0 z-10 -mx-6 flex flex-wrap gap-2 border-b border-line bg-bg/95 px-6 py-3 backdrop-blur"
    >
      {children}
    </aside>
  );
}

/** What is only known once a case was decided. */
function CaseChips({ view }: { readonly view: CaseJson }) {
  const source = SOURCES[view.ai.source];
  return (
    <>
      <EscrowChip mode={view.ledger.escrowMode} />
      <Chip
        testId="decision-source"
        label="Decision"
        value={`${view.ai.source} · ${source.gloss}`}
        tone={source.tone}
      />
      {view.ai.source !== "live" && (
        <Chip testId="frozen-answer" label="AI" value="frozen answer" tone="frozen" />
      )}
      <Chip testId="research-mode" label="Research" value={view.research.mode} />
      <Chip testId="ai-cost" label="AI cost" value={usd(view.ai.usage.costMicroUsd)} />
      <Chip testId="case-status" label="Case" value={view.status} />
    </>
  );
}

interface ModeBarProps {
  /** From the server environment: the ledger is known before any case exists. */
  readonly ledger: LedgerMode;
  readonly network: string;
  readonly view: CaseJson | null;
}

/**
 * Through every step of the demo the ledger, the escrow mode, the source of the decision, the
 * research mode and the AI cost are in sight.
 */
export function ModeBar({ ledger, network, view }: ModeBarProps) {
  return (
    <StickyBar label="Modes of this demo">
      <LedgerChip mode={view?.ledger.mode ?? ledger} network={network} />
      {view === null ? (
        <span className="self-center text-xs text-muted">
          The escrow mode, the decision source and the AI cost appear with the first decision.
        </span>
      ) : (
        <CaseChips view={view} />
      )}
    </StickyBar>
  );
}
