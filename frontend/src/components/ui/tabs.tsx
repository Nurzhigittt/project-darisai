"use client";

import { Lock } from "lucide-react";
import Link from "next/link";
import { useId } from "react";

import { cn } from "@/lib/utils";

export type Tab = {
  id: string;
  href: string;
  label: string;
  /** A short count shown beside the name. */
  count?: string | null;
  /** The view has nothing to show yet: the tab is not a link, and `note` says why. */
  locked?: boolean;
};

/** The one row of section tabs: a lecture, a course, the courses section and a past lecture. */
export function Tabs({
  label,
  tabs,
  current,
  note,
  className,
}: {
  label: string;
  tabs: Tab[];
  current: string;
  /** Why some tabs are locked. Printed under the row: a tooltip never reaches a touch screen. */
  note?: string | null;
  className?: string;
}) {
  const noteId = useId();
  // One height for every tab, so every name sits on the same baseline and the row never jumps.
  const base = "-mb-px inline-flex min-h-12 items-center gap-2 border-b-[3px] px-2 font-display text-base font-medium sm:px-4";
  return (
    <div className={className}>
      <nav aria-label={label} className="flex flex-wrap items-end gap-x-1 border-b border-border">
        {tabs.map((tab) => {
          const active = tab.id === current;
          if (tab.locked && !active) {
            return (
              <span
                key={tab.id}
                aria-disabled="true"
                aria-describedby={note ? noteId : undefined}
                className={cn(base, "cursor-not-allowed gap-1.5 border-transparent text-muted")}
              >
                <Lock aria-hidden className="size-3.5 shrink-0" strokeWidth={2.25} />
                {tab.label}
              </span>
            );
          }
          return (
            <Link
              key={tab.id}
              href={tab.href}
              aria-current={active ? "page" : undefined}
              className={cn(base, active ? "border-primary text-foreground" : "border-transparent text-muted hover:text-foreground")}
            >
              {tab.label}{" "}
              {tab.count != null ? (
                <span className="rounded-full bg-neutral-soft px-2 py-0.5 text-[13px] font-semibold tabular-nums text-muted-strong">{tab.count}</span>
              ) : null}
            </Link>
          );
        })}
      </nav>
      {note ? <p id={noteId} className="mt-2 text-sm text-muted">{note}</p> : null}
    </div>
  );
}
