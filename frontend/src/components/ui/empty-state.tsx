import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export function EmptyState({
  icon,
  title,
  body,
  action,
  headingLevel = 2,
  framed = true,
}: {
  icon?: ReactNode;
  title: string;
  body?: string;
  action?: ReactNode;
  /** Pick the level that follows the page's outline; h2 when the state sits right under the h1. */
  headingLevel?: 2 | 3;
  /** Off when the state already sits inside a panel or sheet, so it is not a card inside a card. */
  framed?: boolean;
}) {
  const Heading = headingLevel === 3 ? "h3" : "h2";
  return (
    <div className={cn("text-center", framed ? "app-panel app-panel-mint px-6 py-12" : "px-2 py-8")}>
      {icon ? (
        <div className="mx-auto mb-3 flex size-8 items-center justify-center text-muted">
          {icon}
        </div>
      ) : null}
      <Heading className="text-lg font-medium">{title}</Heading>
      {body ? <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted">{body}</p> : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}
