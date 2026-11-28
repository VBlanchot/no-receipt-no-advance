import Link from "next/link";
import type { ReactNode } from "react";

interface PageHeaderProps {
  readonly title: string;
  /** One or two sentences on what the page does. */
  readonly children: ReactNode;
}

/** The top of every page under the home page: the way back, the title, and what the page is for. */
export function PageHeader({ title, children }: PageHeaderProps) {
  return (
    <header className="pt-10 pb-6">
      <Link href="/" className="font-mono text-xs text-muted underline underline-offset-4">
        No receipt, no advance
      </Link>
      <h1 className="mt-3 text-3xl font-bold">{title}</h1>
      <p className="mt-2 max-w-2xl text-sm text-muted">{children}</p>
    </header>
  );
}
