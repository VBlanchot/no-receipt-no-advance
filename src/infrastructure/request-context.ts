import { AsyncLocalStorage } from "node:async_hooks";

/**
 * One store per request, followed by Node across awaits: the logger finds the correlation id by
 * itself, so no function has to carry it as a parameter just to log.
 */
const storage = new AsyncLocalStorage<string>();

export function runWithCorrelationId<Result>(correlationId: string, run: () => Result): Result {
  return storage.run(correlationId, run);
}

export function currentCorrelationId(): string | undefined {
  return storage.getStore();
}
