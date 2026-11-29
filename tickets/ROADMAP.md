light version: in progress

Goal: a clean local app that shows what ProofPay does, then an online demo in mock mode and a
README that works as a shop window. `retravail` is the working main. Each step has its own branch,
merged into `retravail` once `npm run quality:full` is green and the change has been reviewed.

## The test key: real risks and what we do

The financier key is a throwaway testnet key: TKAS have no value and `env.ts` refuses any network
that is not a testnet. The remaining risks are small, and each has a guard:

- **Accidental commit:** the key file lives outside the repository, and lint-staged refuses any
  staged file holding a private key (`scripts/refuse-secrets.mjs`).
- **Public demo in on-chain mode:** anyone could drain the wallet and hammer the faucet. The online
  demo stays on the mock ledger; the `kaspa` ledger runs locally only.
- **Habit:** the same code with a real key on mainnet would be dangerous. The mainnet refusal is
  tested and stays tested.

## Steps

| #   | Branch                     | Step                                                                                                                                         | Status                |
| --- | -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- |
| 0   | `fix/prompt-injection`     | Ticket 001: steered invoices are held for a human                                                                                            | merged                |
| 1   | `chore/repo-hygiene`       | Node version, private-key guard, Dependabot, stale branches                                                                                  | merged                |
| 2   | `spike/covenant-repayment` | Prove on testnet that a script can enforce the repayment split (financier: advance + fee, supplier: balance). No-go: an ADR and the fallback | go (ADR 0004), merged |
| 3   | `feat/persistence`         | libSQL (SQLite locally, Turso online): cases, receipts and the double-financing registry survive a restart                                   | merged                |
| 4   | `feat/roles`               | Pick a role without a login (supplier, financier); the debtor gets a signed `/pay/[token]` link                                              | deferred              |
| 5   | `feat/covenant-repayment`  | The debtor pays the covenant, which splits the funds; the debtor signs the invoice hash (`OpCheckSigFromStack`). Only if step 2 is a go      | to do                 |
| 6   | `feat/readable-demo`       | Ticket 002, light version: a plain sentence per step of `/demo`, a reset button; next, Kaspa shown at the lock and a "Try to cheat" page     | in part               |
| 7   | `docs/regenerate-proofs`   | Re-run the testnet proof scripts; `docs/proofs.md` is generated, never written by hand                                                       | to do                 |
| 8   | `feat/scoring`             | Ticket 003: INPI + BODACC scorecard and a backtest published in the README                                                                   | to do                 |
| 9   | `docs/showcase`            | Portfolio README (GIF, txids, scoring quality, limits) and a Vercel deploy in mock mode                                                      | to do                 |

Order: 0 → 1 → 2 (early, because its outcome shapes the debtor page) → 3 → 4 → 5 → 6 → 7 → 8 → 9.
Steps 1 and 8 do not touch the front and can run alongside another step.

**Change of plan for steps 4 and 6.** The goal is to keep the concept and make it readable, not to
build a new product. Separate supplier, financier and debtor spaces (step 4, and the full journeys
of ticket 002) are deferred: `/demo` keeps its six steps, the "glass box" that shows the AI propose
and the code decide, and gains a plain-language layer on top. See ticket 002, "Decision".
