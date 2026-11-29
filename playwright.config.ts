import { defineConfig, devices } from "@playwright/test";

import { E2E_API_TOKEN } from "./tests/e2e/api-token";

const isCI = Boolean(process.env["CI"]);

// A server finances each demo invoice once, for as long as its process lives. Every spec file
// that would finance an invoice another file needs gets a server of its own; the others share
// one. Not 3000: another application listens there on developer machines.
const SHARED_PORT = 3100;
const OWN_PORT = { demo: 3101, verify: 3102, rejection: 3103, reset: 3104 } as const;
const OWN_SPECS = Object.entries(OWN_PORT).map(([name, port]) => ({
  name,
  port,
  spec: `**/${name}.spec.ts`,
}));

/** 127.0.0.1, not localhost: the IPv4 loopback, whatever localhost resolves to. */
const origin = (port: number) => `http://127.0.0.1:${port}`;
const browserOn = (port: number) => ({ ...devices["Desktop Chrome"], baseURL: origin(port) });
const serve = (port: number) => `npm run start -- --port ${port}`;

export default defineConfig({
  testDir: "./tests/e2e",
  forbidOnly: isCI,
  // No retry: a second attempt meets the invoices the first one financed, and cannot pass.
  retries: 0,
  reporter: isCI ? "html" : "list",
  use: { trace: "retain-on-failure" },
  projects: [
    {
      name: "shared",
      testIgnore: OWN_SPECS.map(({ spec }) => spec),
      use: browserOn(SHARED_PORT),
    },
    ...OWN_SPECS.map(({ name, port, spec }) => ({ name, testMatch: spec, use: browserOn(port) })),
  ],
  // The production build, here and in CI: `next dev` refuses a second server in one directory.
  // Playwright starts the servers in this order and waits for each, so the first one builds for
  // all of them.
  webServer: [SHARED_PORT, ...Object.values(OWN_PORT)].map((port, index) => ({
    command: index === 0 ? `npm run build && ${serve(port)}` : serve(port),
    url: origin(port),
    // Never an existing server: a taken port must fail the run, not lend it someone else's app.
    reuseExistingServer: false,
    timeout: 180_000,
    // Pinned whatever the local .env says, because the assertions depend on it: the offline mock
    // ledger, no model (frozen seed answers), no live research (cached company facts), a database
    // that starts empty and ends with the server, and a token of its own, without which the API
    // refuses every request.
    env: {
      LEDGER: "mock",
      DATABASE_URL: ":memory:",
      KASPA_NETWORK: "testnet-10",
      API_TOKEN: E2E_API_TOKEN,
      AI_PROVIDER: "",
      RESEARCH_LIVE: "false",
    },
  })),
});
