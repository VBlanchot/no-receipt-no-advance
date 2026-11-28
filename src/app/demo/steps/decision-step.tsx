import type { CaseJson } from "@/app/demo/demo-api";
import { percent, usd } from "@/app/demo/format";
import { SOURCES, type Tone } from "@/app/demo/modes";
import { Chip, Fact, Mono } from "@/app/demo/ui";

type Finding = CaseJson["proposal"]["findings"][number];

const SEVERITY_TONES: Record<Finding["severity"], Tone> = {
  low: "neutral",
  medium: "frozen",
  high: "refused",
};

/** The score is the one figure of the model the receipt keeps as it came. */
function Proposal({ proposal }: { readonly proposal: CaseJson["proposal"] }) {
  return (
    <div className="flex flex-wrap items-end gap-x-10 gap-y-4">
      <p className="font-mono">
        <span data-testid="ai-score" className="text-5xl font-semibold">
          {proposal.score}
        </span>
        <span className="text-muted"> / 100 score</span>
      </p>
      <Chip
        testId="ai-decision"
        label="AI proposes"
        value={proposal.decision}
        tone={proposal.decision === "refuse" ? "refused" : "neutral"}
      />
      <Chip testId="ai-rate" label="Proposed rate" value={percent(proposal.advanceRateBps)} />
    </div>
  );
}

/** Every finding carries the page it was read on: a claim nobody can check is not shown as one. */
function Findings({ findings }: { readonly findings: readonly Finding[] }) {
  if (findings.length === 0) {
    return <p className="text-sm text-muted">The model cited no source for this proposal.</p>;
  }
  return (
    <ul data-testid="findings" className="space-y-3">
      {findings.map(({ fact, sourceUrl, date, severity }) => (
        <li key={`${sourceUrl} ${fact}`} className="rounded-md border border-line bg-panel p-3">
          <p className="mb-2 text-sm">{fact}</p>
          <p className="flex flex-wrap items-center gap-3">
            <Chip label="Severity" value={severity} tone={SEVERITY_TONES[severity]} />
            <Mono>{date}</Mono>
            <a
              href={sourceUrl}
              target="_blank"
              rel="noreferrer"
              className="font-mono text-xs break-all underline underline-offset-4"
            >
              {sourceUrl}
            </a>
          </p>
        </li>
      ))}
    </ul>
  );
}

/** Who answered, from what, and for how much: the trace the receipt keeps of the model. */
function Provenance({ view }: { readonly view: CaseJson }) {
  const { source, model, usage } = view.ai;
  return (
    <dl>
      <Fact label="Decision source">
        <Mono>
          {source} ({SOURCES[source].gloss})
        </Mono>
      </Fact>
      <Fact label="Model" testId="ai-model">
        <Mono>
          {model.provider} / {model.name}
        </Mono>
      </Fact>
      <Fact label="AI cost of the case">
        <Mono>
          {usd(usage.costMicroUsd)} for {usage.inputTokens} input and {usage.outputTokens} output
          tokens
        </Mono>
      </Fact>
      <Fact label="Company research">
        <Mono>
          {view.research.mode}, queried {view.research.queriedAt}, sources hash{" "}
          {view.research.sourcesHash}
        </Mono>
      </Fact>
      <Fact label="Suspicious content" testId="suspicious-content">
        {view.proposal.suspiciousContent
          ? "Reported by the model: a human must approve."
          : "None reported by the model."}
      </Fact>
    </dl>
  );
}

const HEADING = "mt-6 mb-2 text-xs tracking-widest text-muted uppercase";

/** What the model proposed, as it came: a proposal only, the next step decides (rule 1). */
export function DecisionStep({ view }: { readonly view: CaseJson }) {
  return (
    <>
      <Proposal proposal={view.proposal} />
      <h3 className={HEADING}>Reasons claimed by the model, not verified</h3>
      <ul data-testid="ai-reasons" className="list-inside list-disc space-y-1 text-sm">
        {view.proposal.reasons.map((reason) => (
          <li key={reason}>{reason}</li>
        ))}
      </ul>
      <h3 className={HEADING}>Findings and cited sources</h3>
      <Findings findings={view.proposal.findings} />
      <h3 className={HEADING}>Trace</h3>
      <Provenance view={view} />
    </>
  );
}
