/** The few building blocks every step of the demo is made of. */
import type { ReactNode } from "react";

import type { ApiRequest } from "@/app/api-client";
import { kas, sompi } from "@/app/demo/format";
import type { LedgerMode, Tone } from "@/app/demo/modes";
import type { Demo, DemoAction } from "@/app/demo/use-demo-case";
import { transactionUrl } from "@/financing-ledger/kaspa/client";

const TONES: Record<Tone, string> = {
  neutral: "border-line text-text",
  chain: "border-kaspa/60 text-kaspa",
  frozen: "border-frozen/60 text-frozen",
  refused: "border-refused/60 text-refused",
};

interface ChipProps {
  readonly label: string;
  readonly value: string;
  readonly tone?: Tone;
  readonly testId?: string;
}

export function Chip({ label, value, tone = "neutral", testId }: ChipProps) {
  return (
    <span
      data-testid={testId}
      className={`inline-flex items-baseline gap-2 rounded-full border px-3 py-1 font-mono text-xs ${TONES[tone]}`}
    >
      <span className="tracking-widest text-muted uppercase">{label}</span>
      <span>{value}</span>
    </span>
  );
}

export function Mono({ children }: { readonly children: ReactNode }) {
  return <span className="font-mono text-xs break-all">{children}</span>;
}

/** An amount is always written twice: in KAS to be read, in sompi to be checked. */
export function Amount({ sompi: amount }: { readonly sompi: string }) {
  return (
    <span className="font-mono">
      <strong className="text-base">{kas(amount)}</strong>{" "}
      <span className="text-xs text-muted">({sompi(amount)})</span>
    </span>
  );
}

interface FactProps {
  readonly label: string;
  readonly testId?: string;
  readonly children: ReactNode;
}

/** One line of a `<dl>`. */
export function Fact({ label, testId, children }: FactProps) {
  return (
    <div className="grid gap-1 border-b border-line/60 py-2 text-sm last:border-b-0 sm:grid-cols-[11rem_1fr] sm:gap-4">
      <dt className="text-muted">{label}</dt>
      <dd data-testid={testId} className="min-w-0">
        {children}
      </dd>
    </div>
  );
}

interface TxProps {
  readonly txid: string;
  readonly ledger: LedgerMode;
}

/** Only a transaction of the Kaspa ledger exists somewhere a link can lead (rule 7). */
export function Tx({ txid, ledger }: TxProps) {
  if (ledger !== "kaspa") {
    return <Mono>{txid}</Mono>;
  }
  return (
    <a
      href={transactionUrl(txid)}
      target="_blank"
      rel="noreferrer"
      className="font-mono text-xs break-all text-kaspa underline underline-offset-4"
    >
      {txid}
    </a>
  );
}

interface StepProps {
  readonly number: number;
  readonly title: string;
  /** Shown instead of the content while the case has not reached this step. */
  readonly waiting: string;
  /** One plain sentence above the details, for a visitor who knows nothing of the mechanism. */
  readonly headline?: string | undefined;
  readonly children: ReactNode;
}

/** A step is always listed, so the whole lifecycle is on the page before anything happened. */
export function Step({ number, title, waiting, headline, children }: StepProps) {
  const reached = Boolean(children);
  return (
    <section data-testid={`step-${number}`} className="grid grid-cols-[2.5rem_1fr] gap-4">
      <span className={`font-mono text-2xl ${reached ? "text-text" : "text-muted/40"}`}>
        {String(number).padStart(2, "0")}
      </span>
      <div className="min-w-0 border-l border-line pb-10 pl-6">
        <h2 className={`mb-4 text-lg font-semibold ${reached ? "" : "text-muted"}`}>{title}</h2>
        {reached && headline && (
          <p data-testid={`headline-${number}`} className="mb-5 text-lg leading-snug">
            {headline}
          </p>
        )}
        {reached ? children : <p className="text-sm text-muted">{waiting}</p>}
      </div>
    </section>
  );
}

interface ActionButton {
  readonly action: DemoAction;
  readonly label: string;
  readonly request: ApiRequest;
}

interface ActionsProps {
  readonly buttons: readonly ActionButton[];
  readonly demo: Pick<Demo, "busy" | "refusal" | "send">;
}

const BUTTON = "rounded-md border px-4 py-2 text-sm font-medium disabled:opacity-40";
/** The first button is the way forward; the others are the ways out. */
const EMPHASIS = ["border-text bg-text text-bg", "border-line text-text hover:border-muted"];

/**
 * The buttons of a step, and under them the reason of the last refusal if it answered one of
 * them. Nothing can be asked while a request is on its way: a case moves one step at a time.
 */
export function Actions({ buttons, demo }: ActionsProps) {
  const refused = buttons.some(({ action }) => action === demo.refusal?.action);
  return (
    <div className="mt-5 flex flex-wrap items-center gap-3">
      {buttons.map(({ action, label, request }, index) => (
        <button
          key={action}
          type="button"
          disabled={demo.busy !== null}
          onClick={() => demo.send(action, request)}
          className={`${BUTTON} ${EMPHASIS[Math.min(index, 1)]}`}
        >
          {demo.busy === action ? `${label}…` : label}
        </button>
      ))}
      {refused && (
        <p role="alert" data-testid="refusal" className="basis-full text-sm text-refused">
          Refused by the API: {demo.refusal?.message}
        </p>
      )}
    </div>
  );
}
