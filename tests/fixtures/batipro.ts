// The demo story as wire data: BatiPro (supplier) invoices GrandGroupe (debtor), 10 000 KAS.
const HASH = "ab".repeat(32);

export const SUPPLIER_ADDRESS =
  "kaspatest:qpbatipro7ulu4c25dh7fzec9zjyrmlhnkzrg4wmf89q7gzr3gfrsj3uz6";
export const ESCROW_ADDRESS = "kaspatest:pzescrow7ulu4c25dh7fzec9zjyrmlhnkzrg4wmf89q7gzr3gfrsj3uz6";
export const TXID = "cd".repeat(32);
export const DEADLINE = "2027-01-27T00:00:00Z";

export const invoiceJson = {
  number: "FA-2026-0042",
  supplierSiren: "100000009",
  debtorSiren: "200000008",
  supplierAddress: SUPPLIER_ADDRESS,
  amount: "1000000000000",
  dueDate: "2027-01-27",
};

export const assessmentJson = {
  decision: "grant",
  score: 82,
  advanceRateBps: 9000,
  reasons: ["Debtor has no insolvency proceedings on record."],
  findings: [
    {
      fact: "Annual accounts filed for 2025.",
      sourceUrl: "https://www.bodacc.fr/annonce/detail-annonce/C/20260012345/1",
      date: "2026-06-30",
      severity: "low",
    },
  ],
  suspiciousContent: false,
};

/** What the research gave the model: the source its finding cites, with the same date. */
export const researchFactsJson = assessmentJson.findings.map(({ fact, sourceUrl, date }) => ({
  fact,
  sourceUrl,
  date,
}));

// The rate cap and the financier fee are left out on purpose: the policy defaults apply.
export const policyJson = {
  version: 1,
  invoiceCapSompi: "5000000000000",
  approvalThresholdSompi: "1000000000000",
  supplierWhitelist: { [invoiceJson.supplierSiren]: SUPPLIER_ADDRESS },
};

export const researchJson = {
  engine: "vane",
  mode: "cache",
  sourcesHash: HASH,
  queriedAt: "2026-11-28T09:30:00Z",
};

export const receiptJson = {
  schema: "nrna/2",
  caseId: "case-0001",
  seq: 1,
  prevReceiptHash: "00".repeat(32),
  timestamp: "2026-11-28T10:00:00Z",
  clientRef: `hmac:${HASH}`,
  inputHash: HASH,
  model: { provider: "anthropic", name: "claude-haiku-5-5", promptHash: HASH, policyHash: HASH },
  source: "live",
  usage: { inputTokens: 93000, outputTokens: 5300, costMicroUsd: 11950 },
  output: {
    decision: "grant",
    score: 82,
    advanceSompi: "900000000000",
    supplierAddress: SUPPLIER_ADDRESS,
    modelReasons: ["Debtor has no insolvency proceedings on record."],
    governanceReasons: [
      "Approved without a human: under the approval threshold, with no sign of steering the code recognises.",
    ],
  },
};

/** The same decision as it was issued before the reasons were split: nrna/1, still verifiable. */
export const receiptV1Json = {
  ...receiptJson,
  schema: "nrna/1",
  output: {
    decision: "grant",
    score: 82,
    advanceSompi: "900000000000",
    supplierAddress: SUPPLIER_ADDRESS,
    reasons: ["Debtor has no insolvency proceedings on record."],
  },
};

export const escrowJson = {
  mode: "covenant",
  address: ESCROW_ADDRESS,
  lockTxid: TXID,
  amount: "900000000000",
  supplierAddress: SUPPLIER_ADDRESS,
  deadline: DEADLINE,
};
