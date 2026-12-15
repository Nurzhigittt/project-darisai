import type { ReactNode } from "react";

import { Breadcrumbs, type Crumb } from "@/components/shell/breadcrumbs";
import { cn } from "@/lib/utils";

/**
 * The one opening every professor page shares: the path above, the title with its
 * one-line purpose, the page's own action on the right, then the tabs of its section.
 * Content (heroes, panels, tables) starts below it, never inside it.
 */
export function PageHeader({
  crumbs,
  title,
  titleHint,
  titleClassName,
  badge,
  description,
  actions,
  tabs,
  className,
}: {
  crumbs?: Crumb[];
  title: ReactNode;
  /** The full title, for when titleClassName truncates it to one line. */
  titleHint?: string;
  titleClassName?: string;
  badge?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  tabs?: ReactNode;
  className?: string;
}) {
  return (
    <div className={className}>
      {crumbs ? <Breadcrumbs items={crumbs} /> : null}
      <div className={cn("flex flex-wrap items-end justify-between gap-x-6 gap-y-4", crumbs && "mt-3")}>
        <div className="min-w-0 max-w-3xl">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <h1 className={cn("type-page-title min-w-0", titleClassName)} title={titleHint}>{title}</h1>
            {badge}
          </div>
          {description ? <p className="mt-2 max-w-2xl text-base leading-7 text-muted sm:text-lg">{description}</p> : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-3">{actions}</div> : null}
      </div>
      {tabs ? <div className="mt-5 border-b border-border">{tabs}</div> : null}
    </div>
  );
}
