// The Kaspa ledger on the in-memory chain, with BatiPro's receipt: what its tests start from.
import type { DecisionReceipt, Escrow } from "@/domain/entities";
import { receiptCovenant } from "@/financing-ledger/escrow/receipt-covenant";
import { KaspaLedger } from "@/financing-ledger/kaspa/kaspa-ledger";

import { DEADLINE } from "./batipro";
import {
  fakeChain,
  fakeWeb,
  FINANCIER,
  financierKey,
  NETWORK,
  receiptWith,
  sdk,
} from "./fake-kaspa";

export const ADVANCE = 900_000_000_000n;
export const FEE_MARGIN = 300_000n;
export const WALLET = 2_000_000_000_000n;

export const receipt = receiptWith();
/** One character of one reason: the smallest change a forger could try. */
const tampered = receiptWith({ modelReasons: ["Debtor has no insolvency proceedings on record!"] });
export const covenant = receiptCovenant(sdk, receipt, {
  financierAddress: FINANCIER,
  deadline: DEADLINE,
  network: NETWORK,
});

/** A receipt or an escrow that is not the pair the funds were locked on: no script, so no spend. */
export const MISMATCHES: [string, DecisionReceipt, Partial<Escrow>][] = [
  ["a receipt modified by one character", tampered, {}],
  ["a receipt for one sompi more", receiptWith({ advanceSompi: "900000000001" }), {}],
  ["an escrow whose deadline was edited", receipt, { deadline: "2027-01-28T00:00:00Z" }],
];

export const scriptOf = (address: string) => sdk.payToAddressScript(address).script;

/** A ledger on a chain where the financier holds `walletSompi`, and an indexer that knows `known`. */
export function world(walletSompi = WALLET, known: Record<string, unknown> = {}) {
  const chain = fakeChain(walletSompi);
  const web = fakeWeb(known);
  const ledger = new KaspaLedger({
    sdk,
    client: chain.client,
    web,
    financierKey,
    network: NETWORK,
  });
  return { ...chain, web, ledger };
}

/** A world where BatiPro's escrow is already funded. */
export async function funded() {
  const made = world();
  return { ...made, escrow: await made.ledger.lockFunds(receipt, DEADLINE) };
}

/** The error a promise rejects with; a promise that resolves fails the test. */
export const failure = (promise: Promise<unknown>) =>
  promise.then(
    () => {
      throw new Error("Expected a refusal.");
    },
    (error: unknown) => error,
  );
