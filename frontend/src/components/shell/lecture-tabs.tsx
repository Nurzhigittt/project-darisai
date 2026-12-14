"use client";

import Link from "next/link";

import type { Lecture } from "@/lib/api/client";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export type LectureTab = "live" | "results" | "recs";

/**
 * Эфир, Итоги, Рекомендации. Results have data once the lecture has started;
 * recommendations only after it ends. A tab without data is shown disabled.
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
    { id: "live", href: `/p/${lectureId}`, label: t("shell.tabs.live"), available: true },
    { id: "results", href: `/summary/${lectureId}`, label: t("shell.tabs.results"), available: status !== "scheduled" },
    { id: "recs", href: `/brief/${lectureId}`, label: t("shell.tabs.recs"), available: status === "ended" },
  ];
  const anyLocked = tabs.some((tab) => !tab.available && tab.id !== current);
  return (
    <nav aria-label={t("shell.tabs.label")} className={cn("flex flex-wrap items-end gap-x-2 gap-y-1", className)}>
      {tabs.map((tab) => {
        const active = tab.id === current;
        const locked = !tab.available && !active;
        const base = "inline-flex min-h-11 items-center px-3 font-semibold";
        if (locked) {
          return (
            <span key={tab.id} aria-disabled="true" className={cn(base, "cursor-not-allowed text-control")}>
              {tab.label}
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
            {tab.label}
          </Link>
        );
      })}
      {anyLocked ? <span className="self-center px-1 text-sm text-muted">{t("shell.tabs.afterEnd")}</span> : null}
    </nav>
  );
}
