/**
 * One task at a time per key, in arrival order. Every step of a case reads it, waits for the
 * model or the ledger, then writes it back: without this, two requests on the same case would
 * both read the same state, then both lock funds or both chain a receipt with the same seq.
 */
export class KeyedLock {
  private readonly tails = new Map<string, Promise<void>>();

  run<T>(key: string, task: () => Promise<T>): Promise<T> {
    const result = (this.tails.get(key) ?? Promise.resolve()).then(task);
    const settle = (): void => {
      // Nobody queued behind: the key is forgotten, so the map only holds keys in flight.
      if (this.tails.get(key) === tail) {
        this.tails.delete(key);
      }
    };
    // The next task must run even when this one fails, so the stored tail never rejects.
    const tail = result.then(settle, settle);
    this.tails.set(key, tail);
    return result;
  }
}
