// The API as a client sees it, without a server: the exported route functions are called with a
// Request, on the default composition (mock ledger, frozen answers) and a network that refuses.
import { afterEach, beforeEach, expect, vi } from "vitest";

import type { CurrentReceipt } from "@/domain/entities";

/** Test only: never a real token. */
export const API_TOKEN = "test-token-for-unit-tests-only";
/** Blank means unset: whatever the machine running the tests exports, the defaults apply. */
const UNSET = ["LEDGER", "KASPA_NETWORK", "AI_PROVIDER", "RESEARCH_LIVE", "HMAC_SECRET"];

type Route = (request: Request, context: { params: Promise<unknown> }) => Promise<Response>;

interface Call {
  readonly method?: "GET" | "POST";
  readonly body?: unknown;
  readonly params?: Record<string, string>;
  /** Null sends no authorization header. */
  readonly token?: string | null;
}

/** What the tests read of a case answer. The rest is matched as plain JSON. */
export interface CaseBody {
  readonly id: string;
  readonly status: string;
  readonly decision: {
    readonly advanceSompi: string;
    readonly modelReasons: string[];
    readonly governanceReasons: string[];
  };
  readonly receipts: { readonly hash: string; readonly receipt: CurrentReceipt }[];
  readonly escrow: { readonly address: string; readonly lockTxid: string } | null;
  readonly txids: { readonly advance?: string; readonly repayment?: string };
  readonly repayment: { readonly financierSompi: string; readonly supplierSompi: string } | null;
}

/** The single error format of the API. */
export function apiError(code: string) {
  return { error: { code, message: expect.any(String), correlationId: expect.any(String) } };
}

/**
 * Each test gets the server a fresh process would start: an API token, no other variable, an
 * empty case store, and a `fetch` that fails the test if anything tries to leave the process.
 */
export function offlineApi(): void {
  beforeEach(() => {
    for (const name of UNSET) {
      vi.stubEnv(name, "");
    }
    vi.stubEnv("API_TOKEN", API_TOKEN);
    vi.stubGlobal("fetch", () => {
      throw new Error("The API must not reach the network by default.");
    });
    // Where the logger writes: refusals are logged, and would drown the test report.
    vi.spyOn(process.stdout, "write").mockImplementation(() => true);
  });

  afterEach(() => {
    globalThis.nrnaFinancingService = undefined;
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
}

/** Calls a route as Next.js does: a Request, and the dynamic segments as a promise. */
export async function call<Body = CaseBody>(route: Route, options: Call = {}) {
  const { method = "POST", body, params = {}, token = API_TOKEN } = options;
  const request = new Request("http://localhost/api", {
    method,
    headers: token === null ? {} : { authorization: `Bearer ${token}` },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const response = await route(request, { params: Promise.resolve(params) });
  return { status: response.status, body: (await response.json()) as Body };
}
