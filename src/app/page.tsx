import Link from "next/link";

import { loadEnv } from "@/infrastructure/config/env";

// The ledger mode comes from the server environment, so it must be read per request.
export const dynamic = "force-dynamic";

const LINK = "rounded-md border px-4 py-2 text-sm font-medium";

export default function Home() {
  const { LEDGER, KASPA_NETWORK } = loadEnv();

  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col justify-center gap-4 p-8">
      <h1 className="text-4xl font-bold">No receipt, no advance</h1>
      <p className="text-muted">
        An SME gets paid today for a 60-day invoice. The AI scores the invoice, and a Kaspa covenant
        pays the advance only once the AI decision receipt is appended to its state.
      </p>
      <p className="font-mono text-sm text-kaspa" data-testid="ledger-mode">
        Ledger: {LEDGER} · {KASPA_NETWORK}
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
