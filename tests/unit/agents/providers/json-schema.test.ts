import { describe, expect, it } from "vitest";

import { keepKeywords } from "@/agents/providers/json-schema";

const KEEP = new Set(["type", "properties", "required", "additionalProperties", "items", "enum"]);

describe("keepKeywords", () => {
  it("drops every keyword that is not kept, at every depth", () => {
    const schema = {
      $schema: "https://json-schema.org/draft/2020-12/schema",
      type: "object",
      properties: {
        score: { type: "integer", minimum: 0, maximum: 100 },
        reasons: { type: "array", minItems: 1, items: { type: "string", minLength: 1 } },
        findings: {
          type: "array",
          items: {
            type: "object",
            properties: { date: { type: "string", pattern: "^\\d{4}" } },
            required: ["date"],
            additionalProperties: false,
          },
        },
      },
      required: ["score", "reasons", "findings"],
      additionalProperties: false,
    };

    expect(keepKeywords(schema, KEEP)).toEqual({
      type: "object",
      properties: {
        score: { type: "integer" },
        reasons: { type: "array", items: { type: "string" } },
        findings: {
          type: "array",
          items: {
            type: "object",
            properties: { date: { type: "string" } },
            required: ["date"],
            additionalProperties: false,
          },
        },
      },
      required: ["score", "reasons", "findings"],
      additionalProperties: false,
    });
  });

  it("keeps a property whose name happens to be a dropped keyword", () => {
    const schema = {
      type: "object",
      properties: { minimum: { type: "integer", minimum: 0 }, format: { type: "string" } },
      required: ["minimum", "format"],
    };

    expect(keepKeywords(schema, KEEP)).toEqual({
      type: "object",
      properties: { minimum: { type: "integer" }, format: { type: "string" } },
      required: ["minimum", "format"],
    });
  });

  it("passes a boolean sub-schema through: it has no keyword to drop", () => {
    const schema = { type: "object", properties: { anything: true }, items: false };

    expect(keepKeywords(schema, KEEP)).toEqual(schema);
  });

  it("leaves the values of kept keywords as they are, and the input untouched", () => {
    const schema = { type: "string", enum: ["low", "medium", "high"], maxLength: 6 };
    const before = structuredClone(schema);

    expect(keepKeywords(schema, KEEP)).toEqual({ type: "string", enum: ["low", "medium", "high"] });
    expect(schema).toEqual(before);
  });
});
