# 003 · Score from public accounts, and prove the score with a backtest

- **Type:** feature (AI, governance), docs
- **Priority:** P2: a judge asked how the AI scores a company from its finances, and today it
  does not read any figure
- **Area:** `src/agents/research/`, `src/governance/`, `scripts/`, `docs/backtest/`, README

## Today

The risk agent sees no financial figure. It receives the invoice and its document, the company
register (`recherche-entreprises`: identity, category, active or closed) and the BODACC
(collective proceedings, striking-off, and the date of the last filed accounts, without their
content). The score is a qualitative judgement on whether the **debtor** can pay.

That fits factoring, where the main risk is the debtor not paying: the debtor is often a large
group whose accounts are public. On the supplier side the risk is mostly fraud, and governance
already handles it without AI (whitelist, double-financing id, usual address).

## Are the accounts public? Partly

- Filing with the court registry is mandatory for SARL, SAS and SA, and it is announced in the
  BODACC.
- **Micro-companies may keep their accounts confidential**, and small companies may hide their
  income statement. Many companies do not file at all.
- Filed accounts are open data at the **INPI** (data.inpi.fr, with an API).

## Scope decided (portfolio)

The score is built from **INPI + BODACC** only. No Banque de France rating, no accounts requested
from the supplier, no open banking.

## Plan

1. **INPI accounts as a research source** for the debtor (and the supplier when published): the
   last two or three years, parsed into typed figures (revenue, net income, equity, debt). The
   facts are screened like the other research sources (ticket 001).
2. **Ratios and a base score in code:** a deterministic, versioned scorecard in `governance/`,
   whose hash goes into the receipt through the policy. The model never computes a ratio.
3. **The AI's job:** read and cross-check the sources (for example an invoice larger than the
   debtor's yearly revenue), flag anomalies, and explain the decision in plain words. It may move
   the base score within a bound set by the policy, or only raise flags that send the case to a
   human.
4. **Missing data is a fact:** confidential accounts or no filing lower the confidence and are
   said in the reasons. They are never read as a good sign.

## Backtest (data in the repo, results in the README, not in the demo)

- **Sample:** a few hundred companies, mixing large and small, including ones that later went
  into collective proceedings.
- **Snapshot:** accounts published before a date T, and **nothing published after T**.
- **Label:** collective proceedings announced in the BODACC within 12 to 24 months after T.
- **Leakage trap:** today's register and BODACC already tell the end of the story (closed
  company, liquidation). The backtest research must read only records dated before T, or the
  score will look excellent for the wrong reason.
- **Measures:** default rate per score band, false positives and false negatives with named
  examples, and stability (the same input scored twice gives the same score).
- **Output:** `docs/backtest/` (inputs, labels, scores, script version) and a README section
  "Scoring quality" with good cases, bad cases and the mistakes.

## Done when

- A case shows the debtor's figures and the ratios the scorecard used, with their INPI source.
- The backtest runs from one script, is reproducible, and its results are in the README.
- Tests cover the scorecard bands, missing accounts, and the leakage guard (a record after T is
  refused).
