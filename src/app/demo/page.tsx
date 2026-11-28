import { demoCatalogue } from "@/agents/demo-cases";
import { DemoFlow } from "@/app/demo/demo-flow";
import { loadEnv } from "@/infrastructure/config/env";

// The token and the ledger mode come from the server environment, read at each request.
export const dynamic = "force-dynamic";

/** Without a token the API refuses everything: say how to set one instead of a page of 401s. */
function SetupNotice() {
  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col justify-center gap-4 p-8">
      <h1 className="text-3xl font-bold">Guided demo</h1>
      <p data-testid="setup-notice" className="text-frozen">
        The demo calls the API, and the API refuses every request while API_TOKEN is not set.
      </p>
      <ol className="list-inside list-decimal space-y-1 text-sm text-muted">
        <li>
          Copy <code className="font-mono">.env.example</code> to{" "}
          <code className="font-mono">.env</code>.
        </li>
        <li>
          Set <code className="font-mono">API_TOKEN</code> to a random value, for example the output
          of <code className="font-mono">openssl rand -hex 32</code>.
        </li>
        <li>Restart the server, then reload this page.</li>
      </ol>
    </main>
  );
}

/**
 * The server component reads API_TOKEN and hands it to the page, which then calls the API like
 * any client. That makes whoever can open this page the operator: a single-operator demo, by
 * decision (docs/adr/0003-demo-auth.md).
 */
export default function DemoPage() {
  const { API_TOKEN, LEDGER, KASPA_NETWORK } = loadEnv();
  if (API_TOKEN === undefined) {
    return <SetupNotice />;
  }
  return (
    <DemoFlow
      apiToken={API_TOKEN}
      ledger={LEDGER}
      network={KASPA_NETWORK}
      catalogue={demoCatalogue()}
    />
  );
}
