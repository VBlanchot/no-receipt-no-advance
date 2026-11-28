import type { CaseJson } from "@/app/demo/demo-api";
import { usd } from "@/app/demo/format";
import { ESCROWS, LEDGERS, type LedgerMode, SOURCES } from "@/app/demo/modes";
import { Chip } from "@/app/demo/ui";

/** What is only known once a case was decided. */
function CaseChips({ view }: { readonly view: CaseJson }) {
  const escrow = ESCROWS[view.ledger.escrowMode];
  const source = SOURCES[view.ai.source];
  return (
    <>
      <Chip
        testId="escrow-mode"
        label="Escrow"
        value={`${view.ledger.escrowMode} · ${escrow.gloss}`}
        tone={escrow.tone}
      />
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
 * Stays at the top of the window through every step: whatever the page shows below, the ledger,
 * the escrow mode, the source of the decision, the research mode and the AI cost are in sight.
 */
export function ModeBar({ ledger, network, view }: ModeBarProps) {
  const mode = view?.ledger.mode ?? ledger;
  return (
    <aside
      aria-label="Modes of this demo"
      className="sticky top-0 z-10 -mx-6 flex flex-wrap gap-2 border-b border-line bg-bg/95 px-6 py-3 backdrop-blur"
    >
      <Chip
        testId="ledger-mode"
        label="Ledger"
        value={`${mode} · ${LEDGERS[mode].gloss} · ${network}`}
        tone={LEDGERS[mode].tone}
      />
      {view === null ? (
        <span className="self-center text-xs text-muted">
          The escrow mode, the decision source and the AI cost appear with the first decision.
        </span>
      ) : (
        <CaseChips view={view} />
      )}
    </aside>
  );
}
