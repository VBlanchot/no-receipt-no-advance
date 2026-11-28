import Link from "next/link";

import type { CaseJson } from "@/app/demo/demo-api";
import { Mono } from "@/app/demo/ui";

type Entry = CaseJson["receipts"][number];

/** The receipt as a file: exactly the JSON that was hashed, so /verify recomputes the same hash. */
function downloadOf({ receipt }: Entry) {
  return {
    name: `receipt-${receipt.caseId}-seq${receipt.seq}.json`,
    href: `data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify(receipt, null, 2))}`,
  };
}

/** The one light surface of the page: the receipt is the object everything else hangs on. */
function Paper({ entry }: { readonly entry: Entry }) {
  return (
    <figure className="rounded-sm bg-paper text-ink shadow-lg">
      <figcaption className="flex flex-wrap justify-between gap-2 border-b border-dashed border-ink/40 px-5 py-3 font-mono text-xs tracking-widest uppercase">
        <span>Decision receipt</span>
        <span data-testid="receipt-seq">seq {entry.receipt.seq}</span>
      </figcaption>
      <pre
        data-testid="receipt-json"
        className="px-5 py-4 font-mono text-xs leading-relaxed break-words whitespace-pre-wrap"
      >
        {JSON.stringify(entry.receipt, null, 2)}
      </pre>
      <p className="border-t border-dashed border-ink/40 px-5 py-3 font-mono text-xs break-all">
        SHA-256 <span data-testid="receipt-hash">{entry.hash}</span>
      </p>
    </figure>
  );
}

/** Each receipt names the hash of the one before it: a human decision adds a link, never edits. */
function Chain({ receipts }: { readonly receipts: readonly Entry[] }) {
  return (
    <ol data-testid="receipt-chain" className="mt-4 space-y-2 text-sm">
      {receipts.map(({ hash, receipt }) => (
        <li key={hash} className="rounded-md border border-line bg-panel p-3">
          <p className="mb-1">
            seq {receipt.seq}, {receipt.output.decision}, issued {receipt.timestamp}
          </p>
          <p className="text-muted">
            hash <Mono>{hash}</Mono>
          </p>
          <p className="text-muted">
            prev <Mono>{receipt.prevReceiptHash}</Mono>
          </p>
        </li>
      ))}
    </ol>
  );
}

const LINK = "rounded-md border border-line px-4 py-2 text-sm hover:border-muted";

/** The decision in force, and the two things to do with it: keep it, and have it checked. */
function InForce({ entry }: { readonly entry: Entry }) {
  const file = downloadOf(entry);
  return (
    <>
      <Paper entry={entry} />
      <p className="mt-4 flex flex-wrap gap-3">
        <a data-testid="receipt-download" download={file.name} href={file.href} className={LINK}>
          Download the receipt (JSON)
        </a>
        <Link href="/verify" className={LINK}>
          Check it on /verify
        </Link>
      </p>
    </>
  );
}

/** The last receipt of the chain is the decision in force: the only one funds can move on. */
export function ReceiptStep({ view }: { readonly view: CaseJson }) {
  return (
    <>
      {view.receipts.slice(-1).map((inForce) => (
        <InForce key={inForce.hash} entry={inForce} />
      ))}
      <h3 className="mt-6 text-xs tracking-widest text-muted uppercase">
        Chain of the case, oldest first
      </h3>
      <Chain receipts={view.receipts} />
    </>
  );
}
