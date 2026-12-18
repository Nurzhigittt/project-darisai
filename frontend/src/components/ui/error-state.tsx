import { AlertCircle } from "lucide-react";
import type { ReactNode } from "react";

export function ErrorState({
  title,
  body,
  action,
  headingLevel = 2,
  framed = true,
}: {
  title: string;
  body: string;
  action?: ReactNode;
  /** Pick the level that follows the page's outline: h1 when the error is the whole page, h2 right under the h1. */
  headingLevel?: 1 | 2 | 3;
  /** Off when the state already sits inside a panel, so it is not a card within a card. */
  framed?: boolean;
}) {
  const Heading = headingLevel === 1 ? "h1" : headingLevel === 3 ? "h3" : "h2";
  return (
    <div
      role="alert"
      className={framed ? "rounded-[20px] border border-danger/25 bg-surface px-6 py-10 text-center" : "py-4 text-center"}
    >
      <AlertCircle aria-hidden className="mx-auto size-6 text-danger" />
      <Heading className={headingLevel === 1 ? "mt-3 text-2xl font-medium" : "mt-3 text-lg font-medium"}>{title}</Heading>
      <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted">{body}</p>
      {action ? <div className="mt-5 flex justify-center">{action}</div> : null}
    </div>
  );
}
