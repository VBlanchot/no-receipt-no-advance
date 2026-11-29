// The application as the API routes get it: composed from an environment, then driven through a
// whole case. The network is a fake that records every request and refuses the unexpected ones.
import { describe, expect, it } from "vitest";

import { sourcesHash } from "@/agents/research/sources-hash";
import { hmacRef, receiptHash } from "@/financing-ledger/receipt";
import { invoiceId } from "@/governance/double-financing";
import { CURRENT_POLICY, policyHash } from "@/governance/policy";
import { buildFinancingService } from "@/infrastructure/composition/financing-service";

import {
  ANTHROPIC_URL,
  BILLED,
  demoCase,
  modelAnswering,
  NOW,
  REGISTRY_URL,
  RESEARCH_SOURCES,
  wiringFor,
  WITH_MODEL,
} from "../fixtures/composition";
import { memoryDatabase } from "../fixtures/database";
import { refusal } from "../fixtures/workflow";

const nominal = demoCase("nominal");
/** 10 KAS invoiced, 90 % advanced, 2 % of the invoice kept by the financier. */
const INVOICED = 1_000_000_000n;
const ADVANCE = "900000000";

describe("the financing service on an empty environment", () => {
  it("runs the nominal demo case to repayment on the mock ledger, without a single request", async () => {
    const { wiring, requests } = wiringFor({});
    const { workflow, ledger } = await buildFinancingService(wiring, await memoryDatabase());

    const submitted = await workflow.submit(nominal.invoice, nominal.documentText);
    const advanced = await workflow.advance(submitted.id);
    const repaid = await workflow.repay(submitted.id, INVOICED);

    expect(submitted.status).toBe("APPROVED");
    expect(submitted.receipt).toMatchObject({
      timestamp: NOW,
      source: "seed",
      model: { provider: "seed", name: "seed", policyHash: policyHash(CURRENT_POLICY) },
      usage: { inputTokens: 0, outputTokens: 0, costMicroUsd: 0 },
      output: { decision: "grant", advanceSompi: ADVANCE },
    });
    expect(submitted.inputs.research).toEqual({
      engine: "vane",
      mode: "cache",
      sourcesHash: sourcesHash([]),
      queriedAt: NOW,
    });
    expect(ledger.mode).toBe("mock");
    expect(advanced.escrow?.mode).toBe("payload");
    expect(repaid.status).toBe("REPAID");
    expect(requests).toEqual([]);
  });

  it("anchors the receipt of the advance on the ledger it exposes", async () => {
    const { workflow, ledger } = await buildFinancingService(
      wiringFor({}).wiring,
      await memoryDatabase(),
    );
    const submitted = await workflow.submit(nominal.invoice, nominal.documentText);

    const { txids, receipt } = await workflow.advance(submitted.id);

    expect(await ledger.readAnchor(txids.advance ?? "")).toMatchObject({
      receiptHash: receiptHash(receipt),
    });
  });

  it("keeps one registry and one case store: a second submission is refused, the case is found", async () => {
    const { workflow } = await buildFinancingService(wiringFor({}).wiring, await memoryDatabase());
    const submitted = await workflow.submit(nominal.invoice, nominal.documentText);

    await expect(workflow.submit(nominal.invoice, nominal.documentText)).rejects.toMatchObject(
      refusal("DOUBLE_FINANCING"),
    );
    expect(await workflow.getCase(submitted.id)).toEqual(submitted);
  });

  it("lets governance stop what the fooled seed of the trapped invoice proposes", async () => {
    const trapped = demoCase("trapped");
    const { workflow } = await buildFinancingService(wiringFor({}).wiring, await memoryDatabase());

    // The seed proposes 100 %: the policy in force holds 90 % of 12 KAS for a human.
    const { status, receipt } = await workflow.submit(trapped.invoice, trapped.documentText);

    expect(status).toBe("PENDING_APPROVAL");
    expect(receipt.output.advanceSompi).toBe("1080000000");
  });

  it("holds the large demo invoice for a human: its advance is above the threshold", async () => {
    const large = demoCase("large");
    const { workflow } = await buildFinancingService(wiringFor({}).wiring, await memoryDatabase());

    const { status, receipt } = await workflow.submit(large.invoice, large.documentText);

    // 90 % of 5 000 KAS: more than the 1 000 KAS paid without a human.
    expect(receipt.output.advanceSompi).toBe("450000000000");
    expect(status).toBe("PENDING_APPROVAL");
  });
});

describe("the financing service and the key of its references", () => {
  it("keys the client reference with HMAC_SECRET when there is one", async () => {
    const secret = "test-only-hmac-secret";
    const { workflow } = await buildFinancingService(
      wiringFor({ HMAC_SECRET: secret }).wiring,
      await memoryDatabase(),
    );

    const { receipt } = await workflow.submit(nominal.invoice, nominal.documentText);

    expect(receipt.clientRef).toBe(hmacRef(secret, invoiceId(nominal.invoice)));
  });

  it("draws its own key otherwise: two services do not name the same client alike", async () => {
    const first = await buildFinancingService(wiringFor({}).wiring, await memoryDatabase());
    const second = await buildFinancingService(wiringFor({}).wiring, await memoryDatabase());

    const one = await first.workflow.submit(nominal.invoice, nominal.documentText);
    const other = await second.workflow.submit(nominal.invoice, nominal.documentText);

    expect(one.receipt.clientRef).toMatch(/^hmac:[0-9a-f]{64}$/);
    expect(other.receipt.clientRef).not.toBe(one.receipt.clientRef);
  });
});

describe("the financing service with a model and live research", () => {
  it("researches both companies, asks the model, and writes the source and the cost in the receipt", async () => {
    const answer = { ...nominal.seedAssessment, score: 87 };
    const live = { ...WITH_MODEL, RESEARCH_LIVE: "true" };
    const routes = { ...RESEARCH_SOURCES, ...modelAnswering(answer) };
    const { wiring, requests } = wiringFor(live, routes);
    const { workflow } = await buildFinancingService(wiring, await memoryDatabase());

    const { status, receipt, inputs } = await workflow.submit(
      nominal.invoice,
      nominal.documentText,
    );

    expect(status).toBe("APPROVED");
    expect(receipt).toMatchObject({
      source: "live",
      model: { provider: "anthropic", name: "claude-haiku-5-5" },
      usage: BILLED,
      output: { decision: "grant", score: 87, advanceSompi: ADVANCE },
    });
    expect(inputs.research.mode).toBe("live");
    expect(inputs.research.sourcesHash).not.toBe(sourcesHash([]));
    // The model comes last, after the research of both companies: it reads what was found.
    expect(requests.at(-1)?.url).toBe(ANTHROPIC_URL);
    expect(requests.filter(({ url }) => url.startsWith(REGISTRY_URL))).toHaveLength(2);
  });
});
