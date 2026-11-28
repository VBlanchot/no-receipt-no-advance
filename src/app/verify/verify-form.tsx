"use client";

import { type DragEvent, useState } from "react";

import { EscrowChip, LedgerChip, StickyBar } from "@/app/demo/mode-bar";
import type { LedgerMode } from "@/app/demo/modes";
import { Chip } from "@/app/demo/ui";
import { CheckList } from "@/app/verify/check-list";
import { useVerification } from "@/app/verify/use-verification";
import type { Verification } from "@/app/verify/verify-api";
import { INDEXER } from "@/financing-ledger/kaspa/client";

/** Where the checks read the ledger: a simulated ledger is never worded as a chain (rule 7). */
const READ_FROM: Record<LedgerMode, string> = {
  mock: "the memory of this server: no chain is read",
  kaspa: `the public indexer ${new URL(INDEXER).host}`,
};

const FIELD = "w-full rounded-md border border-line bg-panel p-3 font-mono text-xs";

interface LedgerBarProps {
  /** From the server environment, until an answer names the ledger it really read. */
  readonly ledger: LedgerMode;
  readonly network: string;
  readonly verification: Verification | null;
}

function LedgerBar({ ledger, network, verification }: LedgerBarProps) {
  const mode = verification?.ledger.mode ?? ledger;
  return (
    <StickyBar label="Ledger the checks read">
      <LedgerChip mode={mode} network={network} />
      {verification && <EscrowChip mode={verification.ledger.escrowMode} />}
      <Chip testId="ledger-source" label="Read from" value={READ_FROM[mode]} />
    </StickyBar>
  );
}

interface FieldProps {
  readonly value: string;
  readonly onEdit: (value: string) => void;
}

/** The receipt is pasted, chosen as a file or dropped: in every case its text is what is sent. */
function ReceiptField({ value, onEdit }: FieldProps) {
  const load = async (file: File | undefined) => {
    if (file !== undefined) {
      onEdit(await file.text());
    }
  };
  const drop = (event: DragEvent) => {
    event.preventDefault();
    void load(event.dataTransfer.files[0]);
  };
  return (
    <div>
      <label className="block text-sm">
        <span className="mb-2 block text-muted">
          Receipt (JSON): paste it, or drop the file downloaded from /demo
        </span>
        <textarea
          data-testid="receipt-input"
          rows={14}
          spellCheck={false}
          value={value}
          placeholder='{ "schema": "nrna/1", … }'
          onChange={(event) => onEdit(event.target.value)}
          onDragOver={(event) => event.preventDefault()}
          onDrop={drop}
          className={FIELD}
        />
      </label>
      <input
        data-testid="receipt-file"
        type="file"
        accept="application/json,.json"
        aria-label="Receipt file"
        onChange={(event) => void load(event.target.files?.[0])}
        className="mt-2 text-xs text-muted"
      />
    </div>
  );
}

function TxidField({ value, onEdit }: FieldProps) {
  return (
    <label className="block text-sm">
      <span className="mb-2 block text-muted">
        Transaction id (optional): left empty, the advance on record for the case is read
      </span>
      <input
        data-testid="txid-input"
        type="text"
        spellCheck={false}
        value={value}
        placeholder="64 hex characters"
        onChange={(event) => onEdit(event.target.value)}
        className={FIELD}
      />
    </label>
  );
}

interface VerifyFormProps {
  /** Handed over by the server component: see docs/adr/0003-demo-auth.md. */
  readonly apiToken: string;
  readonly ledger: LedgerMode;
  readonly network: string;
}

export function VerifyForm({ apiToken, ledger, network }: VerifyFormProps) {
  const [receiptText, setReceiptText] = useState("");
  const [txid, setTxid] = useState("");
  const verifier = useVerification(apiToken);
  // An edit makes the last verdict the verdict of another text: it leaves the page with it.
  const editing = (set: (value: string) => void) => (value: string) => {
    set(value);
    verifier.clear();
  };
  return (
    <>
      <LedgerBar ledger={ledger} network={network} verification={verifier.verification} />
      <form
        className="mt-8 space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          verifier.verify(receiptText, txid);
        }}
      >
        <ReceiptField value={receiptText} onEdit={editing(setReceiptText)} />
        <TxidField value={txid} onEdit={editing(setTxid)} />
        <button
          type="submit"
          disabled={verifier.busy}
          className="rounded-md border border-text bg-text px-4 py-2 text-sm font-medium text-bg disabled:opacity-40"
        >
          {verifier.busy ? "Verifying…" : "Verify the receipt"}
        </button>
        {verifier.refusal !== null && (
          <p role="alert" data-testid="verify-refusal" className="text-sm text-refused">
            {verifier.refusal}
          </p>
        )}
      </form>
      {verifier.verification && <CheckList verification={verifier.verification} />}
    </>
  );
}
