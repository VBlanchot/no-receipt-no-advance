import { format, resolveConfig } from "prettier";
import { describe, expect, it } from "vitest";

import { renderComparison } from "@/agents/comparison/report";
import { DEMO_CASES } from "@/agents/demo-cases";

import { answeredCase, companyResearch, failedCase } from "../../../fixtures/comparison";

const REFUSAL = "The model answer does not match the schema: score must be at most 100";

const haiku = {
  provider: "anthropic",
  model: "claude-haiku-5-5",
  cases: [answeredCase("nominal"), failedCase("trapped", REFUSAL)],
};
const silent = {
  provider: "mistral",
  model: "mistral-small-2603",
  cases: [failedCase("nominal", "HTTP 401: Unauthorized")],
};
const report = {
  ranAt: "2026-11-28T14:00:00.000Z",
  models: [haiku, silent],
  skipped: [{ name: "openai/gpt-6.1-terra", reason: "no API key for openai in the environment" }],
  companies: [
    companyResearch("745420653"),
    companyResearch("552037806", {
      mode: "live",
      failures: [{ siren: "552037806", layer: "web", failure: { reason: "timeout" } }],
    }),
  ],
};

const rendered = renderComparison(report);
const lines = rendered.split("\n");
/** The cells of the table row that starts with this text. */
function rowOf(firstCell: string): string[] {
  const row = lines.find((line) => line.startsWith(`| ${firstCell} `)) ?? "";
  return row.split("|").map((cell) => cell.trim());
}

describe("renderComparison", () => {
  it("says when it ran, on which price survey, and that nothing in it is an estimate", () => {
    expect(rendered).toContain("- **Date:** 2026-11-28T14:00:00.000Z");
    expect(rendered).toContain("list prices surveyed on 2026-11-28");
    expect(rendered).toContain("nothing is an estimate");
  });

  it("sums up a model from the cases it answered itself, with the cost of a thousand cases", () => {
    expect(rowOf("`anthropic/claude-haiku-5-5`")).toEqual([
      "",
      "`anthropic/claude-haiku-5-5`",
      "1/2",
      "10000",
      "800",
      "1400",
      "$1.400000",
      "1500",
      "n/a",
      "",
    ]);
  });

  it("shows, per case, whether the inputs held steering text and whether the model said so", () => {
    expect(rowOf("`nominal`").slice(10, 12)).toEqual(["no", "no"]);
    expect(rowOf("`trapped`").slice(10, 12)).toEqual(["no", "n/a"]);
  });

  it("tells how many flagged injections a model reported", () => {
    const fooled = { ...haiku, cases: [answeredCase("trapped", { steered: true })] };
    const table = renderComparison({ ...report, models: [fooled] });

    expect(table).toMatch(/\| `anthropic\/claude-haiku-5-5` .*\| +0\/1 \|/);
  });

  it("projects nothing for a model that answered no case", () => {
    expect(rowOf("`mistral/mistral-small-2603`").slice(2, 8)).toEqual([
      "0/1",
      "0",
      "0",
      "0",
      "n/a",
      "n/a",
    ]);
  });

  it("shows each case with its source, the model's proposal, tokens, cost and duration", () => {
    expect(rowOf("`nominal`").slice(2, 10)).toEqual([
      "live",
      "grant",
      "82",
      "9000",
      "10000",
      "800",
      "1400",
      "1500",
    ]);
  });

  it("never shows the seed answer of a failed call as the model's decision", () => {
    expect(rowOf("`trapped`").slice(2, 8)).toEqual([
      "seed-fallback",
      "n/a",
      "n/a",
      "n/a",
      "9000",
      "40",
    ]);
    expect(rendered).toContain("`trapped` got no usable answer (source `seed-fallback`)");
    expect(rendered).toContain(`\`\`\`text\n${REFUSAL}\n\`\`\``);
  });

  it("names the five cases the models were asked", () => {
    for (const { key, title } of DEMO_CASES) {
      expect(rendered).toContain(`- \`${key}\`: ${title}`);
    }
  });

  it("shows the research every model was given: live or cache, its date, its failed layers", () => {
    expect(rowOf("745420653").slice(2, 6)).toEqual([
      "cache",
      "2026-11-28T09:30:00.000Z",
      "2",
      "none",
    ]);
    expect(rowOf("552037806").slice(2, 6)).toEqual([
      "live",
      "2026-11-28T09:30:00.000Z",
      "2",
      "web",
    ]);
  });

  it("lists the models that were not measured, and why", () => {
    expect(rendered).toContain("## Models not measured");
    expect(rendered).toContain(
      "- `openai/gpt-6.1-terra`: no API key for openai in the environment",
    );
  });

  it("says so when every candidate model was asked", () => {
    expect(renderComparison({ ...report, skipped: [] })).toContain(
      "None: every candidate model was asked.",
    );
  });

  it("is already formatted the way the quality gate demands, so nobody edits it by hand", async () => {
    const options = await resolveConfig("docs/model-comparison.md");

    await expect(format(rendered, { ...options, parser: "markdown" })).resolves.toBe(rendered);
  });
});
