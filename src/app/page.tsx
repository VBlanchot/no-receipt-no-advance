import Link from "next/link";

import { LedgerChip } from "@/app/demo/mode-bar";
import { loadEnv } from "@/infrastructure/config/env";

// The ledger mode comes from the server environment, so it must be read per request.
export const dynamic = "force-dynamic";

const LINK = "rounded-md border px-4 py-2 text-sm font-medium";

export default function Home() {
  const { LEDGER, KASPA_NETWORK } = loadEnv();

  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col justify-center gap-4 p-8">
      <h1 className="text-4xl font-bold">ProofPay</h1>
      <p className="text-lg font-medium">No receipt, no advance.</p>
      <p className="text-muted">
        An SME gets paid today for a 60-day invoice. The AI scores the invoice; on Kaspa the advance
        is locked at a script address derived from the AI decision receipt, and the node only lets
        it leave for that supplier, for that amount.
      </p>
      <p>
        <LedgerChip mode={LEDGER} network={KASPA_NETWORK} />
      </p>
      <nav className="mt-2 flex flex-wrap gap-3">
        <Link href="/demo" className={`${LINK} border-text bg-text text-bg`}>
          Run the guided demo
        </Link>
        <Link href="/verify" className={`${LINK} border-line hover:border-muted`}>
          Verify a receipt
        </Link>
      </nav>
    </main>
  );
}
