/**
 * What each mode really is, in the words the page shows next to its name (rule 7). One table per
 * mode, read by the bar at the top and by the steps, so a mode is never described two ways.
 */
import type { CaseJson } from "@/app/demo/demo-api";

/** chain: a fact a network enforces. frozen: not the real thing. refused: stopped by the code. */
export type Tone = "neutral" | "chain" | "frozen" | "refused";

interface Mode {
  readonly gloss: string;
  readonly tone: Tone;
}

export type LedgerMode = CaseJson["ledger"]["mode"];

export const LEDGERS: Record<LedgerMode, Mode> = {
  mock: { gloss: "simulated ledger, no chain transaction", tone: "frozen" },
  kaspa: { gloss: "Kaspa testnet, real transactions", tone: "chain" },
};

/** Only a covenant is enforced by the network: a payload escrow never borrows its colour. */
export const ESCROWS: Record<CaseJson["ledger"]["escrowMode"], Mode> = {
  covenant: { gloss: "a script fixes the destination and the amount", tone: "chain" },
  payload: { gloss: "no script, the application checks the rules", tone: "frozen" },
};

/** An answer that no model gave for this case is frozen, and is never shown as anything else. */
export const SOURCES: Record<CaseJson["ai"]["source"], Mode> = {
  live: { gloss: "answered by the model for this case", tone: "neutral" },
  seed: { gloss: "no model was called", tone: "frozen" },
  "seed-fallback": { gloss: "the model call failed", tone: "frozen" },
};
