// The go / no-go of the project: does a testnet-10 node itself refuse an advance that is not
// exactly the amount, to the supplier? It locks funds in the escrow, hands the node two spends
// that break the rule and one that follows it, and records what the node answered.
//
//   node scripts/prove-covenant.mjs
//     dry run: offline, throwaway keys, everything built and signed, nothing submitted or written
//   node scripts/prove-covenant.mjs --submit --financier-key <file> --supplier <address>
//     real run on testnet-10; writes docs/proofs.md only if the network enforced the rule
import { NETWORK, awaitEscrowUtxo } from "./proof/chain.mjs";
import { renderProofs } from "./proof/report.mjs";
import { assertFeeCovered, attempt, lock, pause, runProof } from "./proof/harness.mjs";
import { proofFailures } from "./proof/verdict.mjs";
import "./src-alias.mjs";

/** 2 KAS: every output stays above 1 KAS, under which storage mass (KIP-9) gets expensive. */
const ADVANCE_SOMPI = 200_000_000n;
/** About one hour at ten blocks per second: if the run fails, the financier gets the funds back. */
const REFUND_DELAY_DAA = 36_000n;

// The vendored Node.js build is CommonJS, so the whole SDK is its default export.
const { default: sdk } = await import("../vendor/kaspa-wasm/kaspa.js");
const { buildAdvanceCovenant } = await import("../src/financing-ledger/escrow/covenant-script.ts");
const { buildAdvanceSpend } = await import("../src/financing-ledger/escrow/covenant-spend.ts");
const { FEE_MARGIN_SOMPI } = await import("../src/financing-ledger/kaspa/kaspa-ledger.ts");
const { encodeAnchorPayload } = await import("../src/financing-ledger/protocol.ts");
const { sha256Hex } = await import("../src/financing-ledger/receipt.ts");

/** The script fixes the single output, so the fee is the ledger's margin locked above the advance. */
const LOCKED_SOMPI = ADVANCE_SOMPI + FEE_MARGIN_SOMPI;

/** @typedef {import("./proof/harness.mjs").Financier} Financier */
/** @typedef {import("./proof/harness.mjs").Chain} Chain */

/**
 * The rejected spends come first: a refused transaction spends nothing, so one locked output
 * serves the whole proof. They differ from the compliant one by the destination or by one sompi
 * only, and the same key signs all three: if the node refuses them, it is the script speaking.
 *
 * @param {string} financierAddress
 * @param {string} supplierAddress
 */
function plannedSpends(financierAddress, supplierAddress) {
  return [
    {
      label: "wrong destination",
      toAddress: financierAddress,
      amountSompi: ADVANCE_SOMPI,
      compliant: false,
    },
    {
      label: "wrong amount",
      toAddress: supplierAddress,
      amountSompi: ADVANCE_SOMPI - 1n,
      compliant: false,
    },
    {
      label: "compliant advance",
      toAddress: supplierAddress,
      amountSompi: ADVANCE_SOMPI,
      compliant: true,
    },
  ];
}

/**
 * @param {Chain} chain
 * @param {Financier} financier
 * @param {string} supplierAddress
 */
async function prove(chain, financier, supplierAddress) {
  const startedAt = new Date().toISOString();
  // A new commitment for every run, hence a new escrow address: no run can reuse an old lock.
  const commitmentText = `nrna covenant proof ${startedAt}`;
  const commitment = sha256Hex(commitmentText);
  const deadlineDaa = chain.daaScore + REFUND_DELAY_DAA;
  const covenant = buildAdvanceCovenant(sdk, {
    supplierAddress,
    advanceSompi: ADVANCE_SOMPI,
    financierAddress: financier.address,
    deadlineDaa,
    commitment,
  });
  const escrow = { address: covenant.p2shAddress, lockTxid: "" };
  escrow.lockTxid = await lock(sdk, chain, financier, {
    address: escrow.address,
    amount: LOCKED_SOMPI,
  });
  const escrowUtxo = await awaitEscrowUtxo(chain, escrow, pause);
  const payload = encodeAnchorPayload(commitment);
  const attempts = [];
  for (const planned of plannedSpends(financier.address, supplierAddress)) {
    const { toAddress, amountSompi } = planned;
    const spend = { escrowUtxo, script: covenant.script, toAddress, amountSompi, payload };
    const transaction = buildAdvanceSpend(sdk, spend, financier.key);
    assertFeeCovered(sdk, transaction, LOCKED_SOMPI - amountSompi);
    attempts.push(await attempt(chain, planned, transaction));
  }
  return {
    network: NETWORK,
    startedAt,
    node: chain.node,
    financierAddress: financier.address,
    supplierAddress,
    advanceSompi: ADVANCE_SOMPI,
    lockedSompi: LOCKED_SOMPI,
    deadlineDaa,
    commitmentText,
    commitment,
    payload,
    escrowAddress: escrow.address,
    redeemScript: covenant.script,
    lockTxid: escrow.lockTxid,
    attempts,
  };
}

await runProof(sdk, process.argv.slice(2), {
  run: prove,
  failures: (run, indexed) => proofFailures(run, run.attempts, indexed),
  render: (run, indexed) => renderProofs({ ...run, indexed }),
});
