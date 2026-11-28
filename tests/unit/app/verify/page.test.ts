// The verification page as the server renders it, before any receipt is handed over.
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import VerifyPage from "@/app/verify/page";

/** Test only: never a real token. */
const TOKEN = "test-token-for-unit-tests-only";

function rendered(environment: Record<string, string>): string {
  for (const name of ["API_TOKEN", "LEDGER", "KASPA_NETWORK"]) {
    vi.stubEnv(name, environment[name] ?? "");
  }
  return renderToStaticMarkup(VerifyPage());
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("/verify", () => {
  it("says how to set the token, and offers no form, while API_TOKEN is unset", () => {
    const page = rendered({});

    expect(page).toContain("setup-notice");
    expect(page).toContain("Verify a receipt");
    expect(page).not.toContain("receipt-input");
  });

  it("names the simulated ledger and where it is read before any receipt is checked", () => {
    const page = rendered({ API_TOKEN: TOKEN });

    expect(page).toContain("receipt-input");
    expect(page).toContain("mock · simulated ledger, no chain transaction · testnet-10");
    expect(page).toContain("the memory of this server: no chain is read");
    expect(page).not.toContain("api-tn10.kaspa.org");
  });

  it("names the Kaspa testnet and its public indexer when the ledger is Kaspa", () => {
    const page = rendered({ API_TOKEN: TOKEN, LEDGER: "kaspa" });

    expect(page).toContain("kaspa · Kaspa testnet, real transactions · testnet-10");
    expect(page).toContain("the public indexer api-tn10.kaspa.org");
    expect(page).not.toContain("simulated ledger");
  });

  it("states what a verified receipt proves, and what it does not", () => {
    const page = rendered({ API_TOKEN: TOKEN });

    expect(page).toContain("What a verified receipt proves");
    expect(page).toContain("By which model and prompt version");
    expect(page).toContain("What it does not prove");
    expect(page).toContain("That the decision was right.");
    expect(page).toContain("That the inputs were true");
    expect(page).toContain("That the debtor will pay.");
  });

  it("shows no verdict and no check before a receipt was verified", () => {
    const page = rendered({ API_TOKEN: TOKEN });

    expect(page).not.toContain('data-testid="verdict"');
    expect(page).not.toContain("✅");
  });
});
