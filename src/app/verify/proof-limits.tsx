/**
 * Stated on the page itself, whatever the result: a row of kept checks must not be read as more
 * than it is. A receipt records a decision; it does not vouch for it.
 */
const PROVES = [
  "Which decision was made: grant or refuse, the capped amount, the supplier address, the rules that decided and the reasons the model claimed.",
  "By which model and prompt version, under which policy (promptHash, policyHash), and from which source: seed, live or seed-fallback.",
  "On which inputs, as a salted hash (inputHash), and when: the timestamp, then the date of the anchor.",
  "That the escrow address is derived from this exact receipt, and that the advance paid the supplier the receipt amount.",
];

const DOES_NOT_PROVE = [
  "That the decision was right.",
  "That the inputs were true: the invoice, its document and the research are hashed, not judged.",
  "That the model is free of bias.",
  "That the debtor will pay.",
];

interface ClaimsProps {
  readonly testId: string;
  readonly title: string;
  readonly claims: readonly string[];
}

function Claims({ testId, title, claims }: ClaimsProps) {
  return (
    <div data-testid={testId} className="rounded-md border border-line bg-panel p-4">
      <h3 className="mb-3 font-semibold">{title}</h3>
      <ul className="list-inside list-disc space-y-2 text-sm text-muted">
        {claims.map((claim) => (
          <li key={claim}>{claim}</li>
        ))}
      </ul>
    </div>
  );
}

export function ProofLimits() {
  return (
    <section aria-label="What a receipt proves" className="mt-12">
      <div className="grid gap-4 md:grid-cols-2">
        <Claims testId="proves" title="What a verified receipt proves" claims={PROVES} />
        <Claims testId="does-not-prove" title="What it does not prove" claims={DOES_NOT_PROVE} />
      </div>
      <p data-testid="who-answers" className="mt-4 max-w-3xl text-sm text-muted">
        These checks run on this server: it holds the receipt to the case it has on record and to
        the ledger named at the top of the page. The hash needs no one: it is the SHA-256 of the
        receipt in canonical JSON (RFC 8785), which anyone can recompute. Whether a network or the
        application guards the escrow is the escrow mode shown with the result.
      </p>
    </section>
  );
}
