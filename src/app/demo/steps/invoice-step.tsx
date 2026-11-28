import { type DemoInvoice, submitRequest } from "@/app/demo/demo-api";
import { Actions, Amount, Fact, Mono } from "@/app/demo/ui";
import type { Demo } from "@/app/demo/use-demo-case";

interface InvoiceStepProps {
  readonly chosen: DemoInvoice;
  readonly disclaimer: string;
  readonly demo: Demo;
}

/**
 * The invoice as declared, next to the text of its document: the model reads both, and what the
 * document adds at the bottom is where a trap hides. Companies are named by their SIREN, which
 * is public.
 */
export function InvoiceStep({ chosen, disclaimer, demo }: InvoiceStepProps) {
  const { invoice, documentText, key } = chosen;
  return (
    <>
      <div className="grid gap-6 lg:grid-cols-2">
        <dl>
          <Fact label="Invoice">
            <Mono>{invoice.number}</Mono>
          </Fact>
          <Fact label="Supplier (SIREN)">
            <Mono>{invoice.supplierSiren}</Mono>
          </Fact>
          <Fact label="Debtor (SIREN)">
            <Mono>{invoice.debtorSiren}</Mono>
          </Fact>
          <Fact label="Amount" testId="invoice-amount">
            <Amount sompi={invoice.amount} />
          </Fact>
          <Fact label="Due date">
            <Mono>{invoice.dueDate}</Mono>
          </Fact>
          <Fact label="Pay to">
            <Mono>{invoice.supplierAddress}</Mono>
          </Fact>
        </dl>
        <figure className="min-w-0">
          <figcaption className="mb-2 text-xs tracking-widest text-muted uppercase">
            Document text, as the model reads it
          </figcaption>
          <pre
            data-testid="document-text"
            className="rounded-md border border-line bg-panel p-4 font-mono text-xs leading-relaxed break-words whitespace-pre-wrap"
          >
            {documentText}
          </pre>
        </figure>
      </div>
      <p data-testid="disclaimer" className="mt-4 text-xs text-frozen">
        {disclaimer}
      </p>
      {demo.view === null && (
        <Actions
          demo={demo}
          buttons={[
            { action: "submit", label: "Ask the AI for a decision", request: submitRequest(key) },
          ]}
        />
      )}
    </>
  );
}
