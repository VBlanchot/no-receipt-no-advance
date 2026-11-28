import { defineConfig, devices } from "@playwright/test";

const isCI = Boolean(process.env["CI"]);
// Not 3000: the Vane search container listens there on developer machines, and
// reuseExistingServer would silently run the suite against it instead of the app.
const E2E_PORT = 3100;
const baseURL = `http://localhost:${E2E_PORT}`;

export default defineConfig({
  testDir: "./tests/e2e",
  forbidOnly: isCI,
  retries: isCI ? 2 : 0,
  reporter: isCI ? "html" : "list",
  use: { baseURL, trace: "on-first-retry" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    // CI tests the production build; locally the dev server is faster to start.
    command: isCI
      ? `npm run build && npm run start -- --port ${E2E_PORT}`
      : `npm run dev -- --port ${E2E_PORT}`,
    url: baseURL,
    reuseExistingServer: !isCI,
    // E2E always runs on the offline mock ledger, whatever the local .env says.
    env: { LEDGER: "mock", KASPA_NETWORK: "testnet-10" },
  },
});
