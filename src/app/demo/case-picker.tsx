import type { DemoInvoice } from "@/app/demo/demo-api";
import { kas } from "@/app/demo/format";

interface CasePickerProps {
  readonly cases: readonly DemoInvoice[];
  readonly picked: string | null;
  /** While a request is on its way, so its answer cannot land on another case. */
  readonly locked: boolean;
  readonly onPick: (demoCase: string) => void;
}

const CARD = "rounded-md border p-4 text-left transition-colors disabled:opacity-40";

/** The five invoices of the demo. Picking one starts its walkthrough from the first step. */
export function CasePicker({ cases, picked, locked, onPick }: CasePickerProps) {
  return (
    <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
      {cases.map(({ key, title, invoice }) => (
        <li key={key} className="flex">
          <button
            type="button"
            aria-pressed={key === picked}
            disabled={locked}
            onClick={() => onPick(key)}
            className={`${CARD} ${key === picked ? "border-text bg-panel" : "border-line hover:border-muted"}`}
          >
            <span className="block font-mono text-xs text-muted">{invoice.number}</span>
            <span className="my-2 block text-sm">{title}</span>
            <span className="block font-mono text-sm">{kas(invoice.amount)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
