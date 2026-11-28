import { PageHeader } from "@/app/page-header";
import { SetupNotice } from "@/app/setup-notice";
import { ProofLimits } from "@/app/verify/proof-limits";
import { VerifyForm } from "@/app/verify/verify-form";
import { loadEnv } from "@/infrastructure/config/env";

// The token and the ledger mode come from the server environment, read at each request.
export const dynamic = "force-dynamic";

const TITLE = "Verify a receipt";

/**
 * Like /demo, the server component hands the API token to the page, which then calls the API as
 * any client would (docs/adr/0003-demo-auth.md). The page checks nothing itself: it shows what
 * POST /api/verify answers.
 */
export default function VerifyPage() {
  const { API_TOKEN, LEDGER, KASPA_NETWORK } = loadEnv();
  if (API_TOKEN === undefined) {
    return <SetupNotice title={TITLE} />;
  }
  return (
    <main className="mx-auto max-w-5xl px-6 pb-24">
      <PageHeader title={TITLE}>
        Hand over a decision receipt. Its hash and its escrow address are recomputed from the
        receipt alone, then held to the case on record and to the ledger. Each check is answered on
        its own, with what was found.
      </PageHeader>
      <VerifyForm apiToken={API_TOKEN} ledger={LEDGER} network={KASPA_NETWORK} />
      <ProofLimits />
    </main>
  );
}
