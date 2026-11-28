// What every workflow test injects: a fake risk agent, a counted random source and a hand clock.
import { RiskAssessment } from "@/domain/entities";
import type { FinancingLedger } from "@/financing-ledger/types";
import type { GovernancePolicy } from "@/governance/policy";
import { SqlCaseStore } from "@/infrastructure/database/case-store";
import { SqlInvoiceRegistry } from "@/infrastructure/database/invoice-registry";
import type { AssessRisk, RiskOpinion } from "@/workflows/decision";
import { FinancingWorkflow } from "@/workflows/financing";

import { assessmentJson, researchFactsJson, researchJson } from "./batipro";
import { memoryDatabase } from "./database";

/** Test only: never a real key. */
export const HMAC_SECRET = "test-only-hmac-secret";
export const DOCUMENT_TEXT = "Invoice FA-2026-0042, site works, contact: Jeanne Martin.";
export const DECIDED_AT = "2026-11-28T10:00:00.000Z";

/** The answer of the risk agent, with the assessment the test wants the model to propose. */
export function opinionWith(patch: Partial<RiskAssessment> = {}): RiskOpinion {
  return {
    assessment: RiskAssessment.parse({ ...assessmentJson, ...patch }),
    source: "live",
    model: { provider: "anthropic", name: "claude-haiku-5-5", promptHash: "ab".repeat(32) },
    usage: { inputTokens: 93000, outputTokens: 5300, costMicroUsd: 11950 },
    research: { ...researchJson, engine: "vane", mode: "cache" },
    researchFacts: researchFactsJson,
  };
}

/** A risk agent that always proposes the same thing, records what it was asked, and can be down. */
function fakeAgent(patch: Partial<RiskAssessment> = {}) {
  const agent = { down: false, asked: [] as Parameters<AssessRisk>[0][] };
  const assess: AssessRisk = async (input) => {
    agent.asked.push(input);
    if (agent.down) {
      throw new Error("Model provider unreachable.");
    }
    return opinionWith(patch);
  };
  return { assess, agent };
}

/** Every draw is filled with the next integer, so ids and salts are known and all different. */
export function countedRandom(): (size: number) => Uint8Array {
  let draws = 0;
  return (size) => new Uint8Array(size).fill(++draws);
}

/** A clock the test moves by hand. */
export function clockAt(instant: string) {
  const clock = { at: new Date(instant), now: () => clock.at };
  return clock;
}

/** What a refusal looks like to the API layer: a name and a stable code. */
export function refusal(code: string) {
  return { name: "Refusal", code };
}

interface Setup {
  readonly ledger: FinancingLedger;
  readonly policy: GovernancePolicy;
  readonly now: () => Date;
  /** What the model proposes for every invoice of the test. */
  readonly assessment?: Partial<RiskAssessment>;
}

/** The composition root of a test: fresh registry, fresh store, nothing shared between tests. */
export async function buildWorkflow(setup: Setup) {
  const { assess, agent } = fakeAgent(setup.assessment);
  const database = await memoryDatabase();
  const workflow = new FinancingWorkflow({
    ledger: setup.ledger,
    policy: setup.policy,
    assess,
    registry: new SqlInvoiceRegistry(database),
    cases: new SqlCaseStore(database),
    hmacSecret: HMAC_SECRET,
    now: setup.now,
    random: countedRandom(),
  });
  /** The ids of the cases the store holds, as a test checks what was opened. */
  const storedCases = async () =>
    (await database.execute("SELECT id FROM cases ORDER BY id")).rows.map(({ id }) => id);
  return { workflow, storedCases, agent };
}
