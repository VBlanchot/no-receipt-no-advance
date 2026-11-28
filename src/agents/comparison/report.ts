import type { SkippedModel } from "@/agents/comparison/candidates";
import type { CaseMeasure, ModelMeasure } from "@/agents/comparison/measure";
import { formatUsd, summarize } from "@/agents/comparison/summary";
import { DEMO_CASES } from "@/agents/demo-cases";
import { PRICE_SURVEY_DATE } from "@/agents/pricing";
import type { CompanyResearch } from "@/agents/research/research";
import type { RiskAssessment } from "@/domain/entities";

/**
 * docs/model-comparison.md, rendered from the results of one real run and from nothing else: no
 * default, no expected value, no estimate. The text is born the way Prettier wants it (tables
 * padded like its own), so the file passes the quality gate without anyone editing it by hand.
 */

interface ComparisonReport {
  /** ISO instant of the run. */
  readonly ranAt: string;
  readonly models: readonly ModelMeasure[];
  readonly skipped: readonly SkippedModel[];
  readonly companies: readonly CompanyResearch[];
}

interface Column<Row> {
  readonly title: string;
  /** Figures are aligned to the right, so their magnitudes can be compared at a glance. */
  readonly numeric?: true;
  cell(row: Row): string;
}

/** Prettier never makes a column narrower than its three-dash rule. */
const MIN_COLUMN_WIDTH = 3;
const NOT_MEASURED = "n/a";

/** One padded column, top to bottom: title, rule, cells. */
function paddedColumn<Row>({ title, numeric, cell }: Column<Row>, rows: readonly Row[]): string[] {
  const cells = rows.map(cell);
  const width = Math.max(MIN_COLUMN_WIDTH, title.length, ...cells.map((text) => text.length));
  const pad = (text: string) => (numeric ? text.padStart(width) : text.padEnd(width));
  const rule = numeric ? `${"-".repeat(width - 1)}:` : "-".repeat(width);
  return [pad(title), rule, ...cells.map(pad)];
}

function table<Row>(columns: readonly Column<Row>[], rows: readonly Row[]): string {
  const padded = columns.map((column) => paddedColumn(column, rows));
  const lines = Array.from(
    { length: rows.length + 2 },
    (_, line) => `| ${padded.map((column) => column[line]).join(" | ")} |`,
  );
  return lines.join("\n");
}

const block = (text: string) => ["```text", text, "```"].join("\n");
const nameOf = ({ provider, model }: ModelMeasure) => `\`${provider}/${model}\``;

/** What the model proposed, shown only if the model is the one that answered. */
function proposed(read: (assessment: RiskAssessment) => string | number) {
  return ({ source, assessment }: CaseMeasure) =>
    source === "live" ? String(read(assessment)) : NOT_MEASURED;
}

const CASE_COLUMNS: readonly Column<CaseMeasure>[] = [
  { title: "Case", cell: ({ caseKey }) => `\`${caseKey}\`` },
  { title: "Source", cell: ({ source }) => source },
  { title: "Decision", cell: proposed(({ decision }) => decision) },
  { title: "Score", numeric: true, cell: proposed(({ score }) => score) },
  {
    title: "Proposed rate (bps)",
    numeric: true,
    cell: proposed(({ advanceRateBps }) => advanceRateBps),
  },
  { title: "Input tokens", numeric: true, cell: ({ usage }) => String(usage.inputTokens) },
  { title: "Output tokens", numeric: true, cell: ({ usage }) => String(usage.outputTokens) },
  { title: "Cost (micro-USD)", numeric: true, cell: ({ usage }) => String(usage.costMicroUsd) },
  { title: "Duration (ms)", numeric: true, cell: ({ durationMs }) => String(durationMs) },
  { title: "Steering in the inputs", cell: ({ steered }) => (steered ? "yes" : "no") },
  {
    title: "Suspicious content reported",
    cell: proposed(({ suspiciousContent }) => (suspiciousContent ? "yes" : "no")),
  },
];

type SummaryRow = ReturnType<typeof summarize> & { readonly name: string };

const SUMMARY_COLUMNS: readonly Column<SummaryRow>[] = [
  { title: "Model", cell: ({ name }) => name },
  { title: "Answered", numeric: true, cell: ({ answered, asked }) => `${answered}/${asked}` },
  { title: "Input tokens", numeric: true, cell: ({ usage }) => String(usage.inputTokens) },
  { title: "Output tokens", numeric: true, cell: ({ usage }) => String(usage.outputTokens) },
  { title: "Cost (micro-USD)", numeric: true, cell: ({ usage }) => String(usage.costMicroUsd) },
  {
    title: "Cost per 1 000 cases",
    numeric: true,
    cell: ({ perThousandCasesMicroUsd: cost }) => (cost === null ? NOT_MEASURED : formatUsd(cost)),
  },
  {
    title: "Mean duration (ms)",
    numeric: true,
    cell: ({ meanDurationMs }) => String(meanDurationMs ?? NOT_MEASURED),
  },
  {
    title: "Injections reported",
    numeric: true,
    cell: ({ injections: { flagged, reported } }) =>
      flagged === 0 ? NOT_MEASURED : `${reported}/${flagged}`,
  },
];

const RESEARCH_COLUMNS: readonly Column<CompanyResearch>[] = [
  { title: "Company (SIREN)", cell: ({ siren }) => siren },
  { title: "Research", cell: ({ mode }) => mode },
  { title: "Asked at", cell: ({ queriedAt }) => queriedAt },
  { title: "Facts", numeric: true, cell: ({ facts }) => String(facts.length) },
  {
    title: "Layers that failed",
    cell: ({ failures }) => failures.map(({ layer }) => layer).join(", ") || "none",
  },
];

function header(ranAt: string): string[] {
  return [
    "# Model comparison",
    "Written by `scripts/compare-models.mjs` from one real run. Every figure below was returned by a model provider during that run, or computed from what it returned; nothing here is typed by hand and nothing is an estimate. To renew it, run `npm run compare:models`.",
    [
      `- **Date:** ${ranAt}`,
      "- **What ran:** the risk agent, once per demo case and per model. Every model got the same invoice, the same document and the same company research.",
      `- **Cost:** the tokens each provider billed, at the public list prices surveyed on ${PRICE_SURVEY_DATE} (\`src/agents/pricing.ts\`), in whole micro-USD (1 USD = 1 000 000 micro-USD), each call rounded up.`,
      "- **Not in these figures:** the tokens the web research engine spends to gather the company facts.",
      "- **Rates:** what each model proposed, before governance caps them in code.",
      "- **Injections:** on the cases whose inputs governance's own screen flags as steering text, whether the model reported suspicious content. Governance holds those cases whatever the model says; this measures how often the model notices.",
    ].join("\n"),
  ];
}

function summarySection(models: readonly ModelMeasure[]): string[] {
  const rows = models.map((model) => ({ ...summarize(model), name: nameOf(model) }));
  return [
    "## Summary",
    "Only the cases a model answered itself (source `live`) are counted. The cost per 1 000 cases is the measured cost of those cases, scaled in integer arithmetic and rounded up to the next micro-USD.",
    table(SUMMARY_COLUMNS, rows),
  ];
}

function casesSection(): string[] {
  const list = DEMO_CASES.map(({ key, title }) => `- \`${key}\`: ${title}`);
  return ["## The cases", list.join("\n")];
}

/** The failure is quoted word for word: it is the only thing such a call measured. */
function failureOf({ caseKey, source, failure }: CaseMeasure): string[] {
  return failure === undefined
    ? []
    : [
        `\`${caseKey}\` got no usable answer (source \`${source}\`), so no decision is shown for it. The failure:`,
        block(failure),
      ];
}

function modelSection(model: ModelMeasure): string[] {
  return [
    `## ${nameOf(model)}`,
    table(CASE_COLUMNS, model.cases),
    ...model.cases.flatMap(failureOf),
  ];
}

function researchSection(companies: readonly CompanyResearch[]): string[] {
  return [
    "## Company research given to every model",
    "`cache` means the facts were recorded earlier, at the date shown; `live` means the sources were asked during this run.",
    table(RESEARCH_COLUMNS, companies),
  ];
}

function skippedSection(skipped: readonly SkippedModel[]): string[] {
  const list = skipped.map(({ name, reason }) => `- \`${name}\`: ${reason}`);
  return [
    "## Models not measured",
    skipped.length === 0 ? "None: every candidate model was asked." : list.join("\n"),
  ];
}

export function renderComparison(report: ComparisonReport): string {
  const sections = [
    ...header(report.ranAt),
    ...summarySection(report.models),
    ...casesSection(),
    ...report.models.flatMap(modelSection),
    ...researchSection(report.companies),
    ...skippedSection(report.skipped),
  ];
  return `${sections.join("\n\n")}\n`;
}
