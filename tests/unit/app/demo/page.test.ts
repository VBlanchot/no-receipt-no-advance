// The demo page as the server renders it, before any click: what a visitor is sent.
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import DemoPage from "@/app/demo/page";

/** Test only: never a real token. */
const TOKEN = "test-token-for-unit-tests-only";

function rendered(environment: Record<string, string>): string {
  for (const name of ["API_TOKEN", "LEDGER", "KASPA_NETWORK"]) {
    vi.stubEnv(name, environment[name] ?? "");
  }
  return renderToStaticMarkup(DemoPage());
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("/demo", () => {
  it("says how to set the token, and starts no demo, while API_TOKEN is unset", () => {
    const page = rendered({});

    expect(page).toContain("API_TOKEN");
    expect(page).toContain("setup-notice");
    expect(page).not.toContain("Pick a demo invoice");
  });

  it("lists the seven demo invoices and names the simulated ledger before any case", () => {
    const page = rendered({ API_TOKEN: TOKEN });

    expect(page.match(/FA-2026-00\d\d/g)).toHaveLength(7);
    expect(page).toContain("mock · simulated ledger, no chain transaction · testnet-10");
    expect(page).toContain("Pick one of the demo invoices above.");
  });

  it("never colours or words the Kaspa ledger as the simulated one", () => {
    const page = rendered({ API_TOKEN: TOKEN, LEDGER: "kaspa" });

    expect(page).toContain("kaspa · Kaspa testnet, real transactions · testnet-10");
    expect(page).not.toContain("simulated ledger");
  });
});
