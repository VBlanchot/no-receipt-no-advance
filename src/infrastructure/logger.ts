import pino, { type DestinationStream, type Logger } from "pino";

import { currentCorrelationId } from "@/infrastructure/request-context";

const REDACTED = "[REDACTED]";

/**
 * A property is hidden by its name, at any depth. Secrets are matched by suffix, so `apiKey`,
 * `x-api-key`, `API_TOKEN` and `privateKey` are all caught while `inputTokens` is not. Free text
 * (an invoice, a request body, a prompt) is hidden as a whole: it may name a person.
 */
const SENSITIVE_NAME =
  /(authorization|cookie|token|secret|password|mnemonic|key|text|body|prompt)$|^content$/i;

type Fields = Record<string, unknown>;

/** Class instances (Error, Date) serialise themselves; only data objects are walked. */
function isFields(value: unknown): value is Fields {
  return (
    typeof value === "object" && value !== null && Object.getPrototypeOf(value) === Object.prototype
  );
}

function redactValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(redactValue);
  }
  return isFields(value) ? redactFields(value) : value;
}

function redactFields(fields: Fields): Fields {
  return Object.fromEntries(
    Object.entries(fields).map(([name, value]) => [
      name,
      SENSITIVE_NAME.test(name) ? REDACTED : redactValue(value),
    ]),
  );
}

/**
 * Pino copies the own properties of an error: a provider error may carry the key it was sent.
 * JavaScript can throw anything: a value that is not an Error was already redacted with the other
 * fields, and spreading it (a string, say) would log it letter by letter.
 */
function serializeError(thrown: unknown): unknown {
  return thrown instanceof Error ? redactFields({ ...pino.stdSerializers.err(thrown) }) : thrown;
}

function correlationFields(): Fields {
  const correlationId = currentCorrelationId();
  return correlationId === undefined ? {} : { correlationId };
}

/**
 * One logger per category ("api", "research", ...). Redaction is built in, not left to each call
 * site, so no caller can forget it (rule 4). `base` replaces Pino's default pid and hostname: a
 * host name often carries a person's name. The destination is a parameter so tests read the lines.
 */
export function createLogger(
  category: string,
  destination: DestinationStream = process.stdout,
): Logger {
  return pino(
    {
      base: { category },
      mixin: correlationFields,
      formatters: { log: redactFields },
      serializers: { err: serializeError },
    },
    destination,
  );
}
