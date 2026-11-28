import type { Completion, CompletionRequest, ProviderAdapter } from "@/agents/providers/provider";

interface FakeProvider extends ProviderAdapter {
  /** Every request received, in order, so a test can check what would have left the machine. */
  readonly requests: CompletionRequest[];
}

/**
 * The provider of the tests: it stands for a real model (so its calls are priced like the real
 * ones) and gives one scripted reply, or fails with one scripted error. No network, no key.
 */
export function fakeProvider(
  identity: Pick<ProviderAdapter, "provider" | "model">,
  reply: Completion | Error,
): FakeProvider {
  const requests: CompletionRequest[] = [];
  return {
    ...identity,
    requests,
    complete(request) {
      requests.push(request);
      return reply instanceof Error ? Promise.reject(reply) : Promise.resolve(reply);
    },
  };
}
