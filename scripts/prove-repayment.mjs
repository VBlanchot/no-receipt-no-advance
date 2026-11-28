// The go / no-go of the repayment covenant: does a testnet-10 node itself refuse a repayment that
// is not the split governance computes (the advance and the fee to the financier, the balance to
// the supplier)? It pays the invoice to the covenant, hands the node three spends that break the
// split and one that follows it, and records what the node answered.
//
//   node scripts/prove-repayment.mjs
//     dry run: offline, throwaway keys, everything built, nothing submitted or written
//   node scripts/prove-repayment.mjs --submit --financier-key <file> --supplier <address>
//     real run on testnet-10; writes its section of docs/proofs.md only if the network enforced it
//
// The financier's wallet plays the debtor: it funds the lock. Nothing else is signed.
import { awaitEscrowUtxo } from "./proof/chain.mjs";
import { renderRepaymentProof } from "./proof/repayment-report.mjs";
import { assertFeeCovered, attempt, lock, pause, runProof } from "./proof/harness.mjs";
import { repaymentFailures } from "./proof/verdict.mjs";
import "./src-alias.mjs";

/** 10 KAS, of which 8 advanced: both outputs stay above 1 KAS, where storage mass is cheap. */
const INVOICE_SOMPI = 1_000_000_000n;
const ADVANCE_SOMPI = 800_000_000n;
/** Above the relay minimum of a two-output spend of this size (about 0.006 KAS on the day). */
const MINER_FEE_SOMPI = 1_000_000n;

// The vendored Node.js build is CommonJS, so the whole SDK is its default export.
const { default: sdk } = await import("../vendor/kaspa-wasm/kaspa.js");
const { buildRepaymentCovenant } =
  await import("../src/financing-ledger/escrow/repayment-script.ts");
const { buildRepaymentSpend } = await import("../src/financing-ledger/escrow/covenant-spend.ts");
const { CURRENT_POLICY } = await import("../src/governance/policy.ts");
const { splitRepayment } = await import("../src/governance/repayment.ts");
const { sha256Hex } = await import("../src/financing-ledger/receipt.ts");

/** The split governance computes today for an invoice paid in full. */
const SPLIT = splitRepayment(
  { invoiceSompi: INVOICE_SOMPI, advanceSompi: ADVANCE_SOMPI, paidSompi: INVOICE_SOMPI },
  CURRENT_POLICY,
);
const BALANCE_SOMPI = SPLIT.supplierSompi - MINER_FEE_SOMPI;

/**
 * The refused spends come first: a refused transaction spends nothing, so one lock serves the
 * whole proof. Each one differs from the compliant split by one sompi or by one address.
 *
 * @param {string} financierAddress
 * @param {string} supplierAddress
 */
function plannedSpends(financierAddress, supplierAddress) {
  const share = SPLIT.financierSompi;
  /** @param {bigint} financier @param {bigint} supplier @param {string} [balanceTo] */
  const outputs = (financier, supplier, balanceTo = supplierAddress) => [
    { address: financierAddress, amount: financier },
    { address: balanceTo, amount: supplier },
  ];
  return [
    {
      label: "financier short by one sompi, given to the supplier",
      outputs: outputs(share - 1n, BALANCE_SOMPI + 1n),
      compliant: false,
    },
    {
      label: "supplier short by one sompi, given to the miner",
      outputs: outputs(share, BALANCE_SOMPI - 1n),
      compliant: false,
    },
    {
      label: "wrong destination: the balance to the financier",
      outputs: outputs(share, BALANCE_SOMPI, financierAddress),
      compliant: false,
    },
    { label: "compliant split", outputs: outputs(share, BALANCE_SOMPI), compliant: true },
  ];
}

/**
 * @param {import("./proof/harness.mjs").Chain} chain
 * @param {import("./proof/harness.mjs").Financier} financier
 * @param {string} supplierAddress
 */
async function prove(chain, financier, supplierAddress) {
  const startedAt = new Date().toISOString();
  // A new commitment for every run, hence a new address: no run can reuse an old lock.
  const commitmentText = `nrna repayment proof ${startedAt}`;
  const commitment = sha256Hex(commitmentText);
  const covenant = buildRepaymentCovenant(sdk, {
    financierAddress: financier.address,
    financierSompi: SPLIT.financierSompi,
    supplierAddress,
    minerFeeSompi: MINER_FEE_SOMPI,
    commitment,
  });
  const paid = { address: covenant.p2shAddress, lockTxid: "" };
  paid.lockTxid = await lock(sdk, chain, financier, {
    address: paid.address,
    amount: INVOICE_SOMPI,
  });
  const escrowUtxo = await awaitEscrowUtxo(chain, paid, pause);
  const attempts = [];
  for (const planned of plannedSpends(financier.address, supplierAddress)) {
    const transaction = buildRepaymentSpend(sdk, {
      escrowUtxo,
      script: covenant.script,
      outputs: planned.outputs,
    });
    const spent = planned.outputs.reduce((sum, output) => sum + output.amount, 0n);
    assertFeeCovered(sdk, transaction, INVOICE_SOMPI - spent);
    attempts.push(await attempt(chain, planned, transaction));
  }
  return {
    startedAt,
    node: chain.node,
    financierAddress: financier.address,
    supplierAddress,
    invoiceSompi: INVOICE_SOMPI,
    advanceSompi: ADVANCE_SOMPI,
    financierSompi: SPLIT.financierSompi,
    minerFeeSompi: MINER_FEE_SOMPI,
    balanceSompi: BALANCE_SOMPI,
    commitmentText,
    commitment,
    escrowAddress: paid.address,
    redeemScript: covenant.script,
    lockTxid: paid.lockTxid,
    attempts,
  };
}

await runProof(sdk, process.argv.slice(2), {
  run: prove,
  failures: (run, indexed) => repaymentFailures(run, run.attempts, indexed),
  render: (run, indexed) => renderRepaymentProof({ ...run, indexed }),
});
