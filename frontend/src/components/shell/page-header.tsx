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
  meta,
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
  /** One line of facts under the title (course, groups, status). Kept one row high, so tabs stay put. */
  meta?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  tabs?: ReactNode;
  className?: string;
}) {
  return (
    <div className={className}>
      {crumbs ? <Breadcrumbs items={crumbs} /> : null}
      <div className={cn("flex flex-wrap items-end justify-between gap-x-6 gap-y-4", crumbs && "mt-3")}>
        <div className="min-w-0 max-w-3xl flex-1 basis-72">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <h1 className={cn("type-page-title min-w-0", titleClassName)} title={titleHint}>{title}</h1>
            {badge}
          </div>
          {meta ? <div className="mt-2 flex min-h-8 flex-wrap items-center gap-2 text-sm text-muted">{meta}</div> : null}
          {description ? <p className="mt-2 max-w-2xl text-base leading-7 text-muted sm:text-lg">{description}</p> : null}
        </div>
        {/* On a phone the action goes under the tabs, so the tabs do not move from one view to the next. */}
        {actions ? <div className={cn("flex flex-wrap items-center gap-3", tabs && "max-sm:order-last")}>{actions}</div> : null}
        {tabs ? <div className="mt-1 basis-full">{tabs}</div> : null}
      </div>
    </div>
  );
}
