import { demoCatalogue } from "@/agents/demo-cases";
import { DemoFlow } from "@/app/demo/demo-flow";
import { SetupNotice } from "@/app/setup-notice";
import { loadEnv } from "@/infrastructure/config/env";

// The token and the ledger mode come from the server environment, read at each request.
export const dynamic = "force-dynamic";

/**
 * The server component reads API_TOKEN and hands it to the page, which then calls the API like
 * any client. That makes whoever can open this page the operator: a single-operator demo, by
 * decision (docs/adr/0003-demo-auth.md).
 */
export default function DemoPage() {
  const { API_TOKEN, LEDGER, KASPA_NETWORK } = loadEnv();
  if (API_TOKEN === undefined) {
    return <SetupNotice title="Guided demo" />;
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
