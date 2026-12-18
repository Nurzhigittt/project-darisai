"use client";

import Link from "next/link";

import type { Lecture } from "@/lib/api/client";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export type LectureTab = "live" | "results" | "recs";

/**
 * Эфир, Итоги, Рекомендации. Results have data once the lecture has started;
 * recommendations only after it ends; the live view closes when it ends. A tab
 * without data is shown disabled.
 */
export function LectureTabs({
  lectureId,
  current,
  status,
  className,
}: {
  lectureId: string;
  current: LectureTab;
  status: Lecture["status"];
  className?: string;
}) {
  const { t } = useI18n();
  const tabs: { id: LectureTab; href: string; label: string; available: boolean }[] = [
    // An ended lecture's live view only redirects to its results, so the tab says it is closed.
    { id: "live", href: `/p/${lectureId}`, label: t("shell.tabs.live"), available: status !== "ended" },
    { id: "results", href: `/summary/${lectureId}`, label: t("shell.tabs.results"), available: status !== "scheduled" },
    { id: "recs", href: `/brief/${lectureId}`, label: t("shell.tabs.recs"), available: status === "ended" },
  ];
  return (
    <nav aria-label={t("shell.tabs.label")} className={cn("flex flex-wrap items-stretch gap-x-2 gap-y-1", className)}>
      {tabs.map((tab) => {
        const active = tab.id === current;
        const locked = !tab.available && !active;
        // Every tab is a column: its name on the top line, any reason under it, so names share one top edge.
        const base = "inline-flex min-h-11 flex-col justify-start px-2 py-2.5 font-medium sm:px-3";
        if (locked) {
          // The reason sits inside the disabled tab, on its own line under the name.
          // Each tab says its own condition: results open at the start, recommendations at the end.
          const key = tab.id === "live" ? "liveEnded" : tab.id === "results" ? "afterStart" : "afterEnd";
          const reason = t(`shell.tabs.${key}`);
          return (
            <span
              key={tab.id}
              aria-disabled="true"
              title={reason}
              className={cn(base, "cursor-not-allowed text-control")}
            >
              <span className="leading-6">{tab.label}</span>
              <span aria-hidden className="mt-0.5 font-sans text-xs font-normal leading-4 text-muted">{t(`shell.tabs.${key}Short`)}</span>
              <span className="sr-only">, {reason}</span>
            </span>
          );
        }
        return (
          <Link
            key={tab.id}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              base,
              active
                ? "text-foreground shadow-[inset_0_-3px_0_var(--primary)]"
                : "text-muted hover:text-foreground",
            )}
          >
            <span className="leading-6">{tab.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
