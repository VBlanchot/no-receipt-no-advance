import { titleOf, type Verification } from "@/app/verify/verify-api";

type Check = Verification["checks"][number];

/** A check with what was found, so a reader sees which link holds and which one breaks. */
function CheckLine({ check }: { readonly check: Check }) {
  return (
    <li
      data-testid={`check-${check.name}`}
      className="grid grid-cols-[2rem_1fr] gap-2 rounded-md border border-line bg-panel p-3"
    >
      <span role="img" aria-label={check.ok ? "kept" : "broken"}>
        {check.ok ? "✅" : "❌"}
      </span>
      <div className="min-w-0">
        <p className="font-medium">
          {titleOf(check.name)} <span className="font-mono text-xs text-muted">{check.name}</span>
        </p>
        <p className={`mt-1 text-sm break-all ${check.ok ? "text-muted" : "text-refused"}`}>
          {check.detail}
        </p>
      </div>
    </li>
  );
}

/** Every check the API answered, in its order: none is left out, kept or broken. */
export function CheckList({ verification }: { readonly verification: Verification }) {
  const { checks, verified } = verification;
  const broken = checks.filter(({ ok }) => !ok).length;
  return (
    <section aria-label="Checks" className="mt-8">
      <p
        data-testid="verdict"
        className={`text-lg font-semibold ${verified ? "" : "text-refused"}`}
      >
        {verified
          ? `✅ Every check holds (${checks.length} of ${checks.length}).`
          : `❌ ${broken} of ${checks.length} checks broken: this receipt is not verified.`}
      </p>
      <ol data-testid="checks" className="mt-4 space-y-2">
        {checks.map((check) => (
          <CheckLine key={check.name} check={check} />
        ))}
      </ol>
    </section>
  );
}
