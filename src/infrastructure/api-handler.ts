import { randomUUID, timingSafeEqual } from "node:crypto";

import type { z } from "zod";

import { sha256Hex } from "@/financing-ledger/receipt";
import { loadEnv } from "@/infrastructure/config/env";
import { DomainError, toHttpError } from "@/infrastructure/errors";
import { createLogger } from "@/infrastructure/logger";
import { runWithCorrelationId } from "@/infrastructure/request-context";

const log = createLogger("api");
const BEARER = /^Bearer (\S+)$/;

/** What a route declares: the Zod schema of each part of the request it reads. */
interface RouteSchemas {
  readonly body?: z.ZodType;
  readonly params?: z.ZodType;
}

type Part = keyof RouteSchemas;

/** The output type of the schema a route declared for a part, or undefined if it declared none. */
type Parsed<Schemas, P extends Part> =
  Schemas extends Record<P, infer Schema extends z.ZodType> ? z.output<Schema> : undefined;

interface RouteInput<Schemas> {
  readonly body: Parsed<Schemas, "body">;
  readonly params: Parsed<Schemas, "params">;
}

/** Next.js 16 gives the dynamic segments as a promise; they are typed by the route's schema. */
interface RouteContext {
  readonly params: Promise<unknown>;
}

/**
 * timingSafeEqual needs two buffers of the same length, and comparing lengths first would tell
 * how long the token is: both sides are hashed, then the digests are compared in constant time.
 */
function sameToken(presented: string, expected: string): boolean {
  return timingSafeEqual(
    Buffer.from(sha256Hex(presented), "hex"),
    Buffer.from(sha256Hex(expected), "hex"),
  );
}

/**
 * Closed by default: with no API_TOKEN the API refuses every request, it never runs open. The
 * caller gets the same answer in every case; only the logs say the server is not configured.
 */
function authenticate(request: Request): void {
  const expected = loadEnv().API_TOKEN;
  if (expected === undefined) {
    log.warn("API_TOKEN is not set: every request is refused.");
  }
  const presented = BEARER.exec(request.headers.get("authorization") ?? "")?.[1];
  if (expected === undefined || presented === undefined || !sameToken(presented, expected)) {
    throw new DomainError("UNAUTHENTICATED", "A valid bearer token is required.");
  }
}

async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new DomainError("VALIDATION", "The request body is not valid JSON.");
  }
}

/** Field paths only: a Zod message or the value itself could send personal data back. */
function parsePart(schema: z.ZodType, value: unknown, part: Part): unknown {
  const result = schema.safeParse(value);
  if (result.success) {
    return result.data;
  }
  const fields = result.error.issues.map((issue) => issue.path.join(".") || "(root)");
  throw new DomainError("VALIDATION", `Invalid ${part}: ${[...new Set(fields)].join(", ")}.`);
}

async function readInput(schemas: RouteSchemas, request: Request, context: RouteContext) {
  return {
    params: schemas.params && parsePart(schemas.params, await context.params, "params"),
    body: schemas.body && parsePart(schemas.body, await readJson(request), "body"),
  };
}

/** JSON has no bigint: sompi leave as decimal strings, the spelling they have in a receipt. */
function toJson(payload: object): string {
  return JSON.stringify(payload, (_key, value: unknown) =>
    typeof value === "bigint" ? value.toString() : value,
  );
}

function jsonResponse(status: number, payload: object, correlationId: string): Response {
  return new Response(toJson(payload), {
    status,
    headers: { "content-type": "application/json", "x-correlation-id": correlationId },
  });
}

/** The single error format of the API. What the registry does not know stays in the logs. */
function errorResponse(thrown: unknown, correlationId: string): Response {
  const { status, code, message } = toHttpError(thrown);
  if (status >= 500) {
    log.error({ err: thrown }, "Request failed");
  } else {
    log.warn({ code }, "Request refused");
  }
  return jsonResponse(status, { error: { code, message, correlationId } }, correlationId);
}

/**
 * Wraps every API route (rule 3). In order: open a request context with a fresh correlation id,
 * authenticate, validate, run the route, serialise. Any failure, at any step, is rendered as
 * `{ error: { code, message, correlationId } }`.
 *
 *   export const POST = apiHandler({ body: Invoice }, ({ body }) => createCase(body));
 */
export function apiHandler<Schemas extends RouteSchemas>(
  schemas: Schemas,
  handle: (input: RouteInput<Schemas>) => object | Promise<object>,
): (request: Request, context: RouteContext) => Promise<Response> {
  return (request, context) => {
    const correlationId = randomUUID();
    return runWithCorrelationId(correlationId, async () => {
      try {
        authenticate(request);
        const input = await readInput(schemas, request, context);
        return jsonResponse(200, await handle(input as RouteInput<Schemas>), correlationId);
      } catch (thrown) {
        return errorResponse(thrown, correlationId);
      }
    });
  };
}
