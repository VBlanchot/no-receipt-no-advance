import type { JsonSchema } from "@/agents/providers/provider";

/**
 * The keywords every provider shows in its structured-output guide. An adapter starts from these
 * and adds only what its own API documents.
 */
export const CORE_KEYWORDS = ["type", "properties", "required", "items", "enum"] as const;

function isSchema(value: unknown): value is JsonSchema {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function subSchema(value: unknown, keep: ReadonlySet<string>): unknown {
  return isSchema(value) ? keepKeywords(value, keep) : value;
}

/** `properties` maps names to schemas: the names are data, never keywords to filter. */
function within(keyword: string, value: unknown, keep: ReadonlySet<string>): unknown {
  if (keyword === "properties" && isSchema(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([name, schema]) => [name, subSchema(schema, keep)]),
    );
  }
  return keyword === "items" ? subSchema(value, keep) : value;
}

/**
 * The schema with only the keywords a provider documents as supported: an unsupported one (a
 * range, a regular expression) makes some APIs refuse the whole request. Dropping a keyword only
 * loosens what the provider enforces; the Zod schema still validates the answer in full.
 */
export function keepKeywords(schema: JsonSchema, keep: ReadonlySet<string>): JsonSchema {
  return Object.fromEntries(
    Object.entries(schema)
      .filter(([keyword]) => keep.has(keyword))
      .map(([keyword, value]) => [keyword, within(keyword, value, keep)]),
  );
}
