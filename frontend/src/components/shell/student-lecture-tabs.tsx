"use client";

import Link from "next/link";

import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/** A student's two pages for one past lecture: the guided review and its review cards. */
export function StudentLectureTabs({ lectureId, current, className }: { lectureId: string; current: "review" | "cards"; className?: string }) {
  const { t } = useI18n();
  const tabs = [
    { id: "review", href: `/replay/${lectureId}`, label: t("replay.title") },
    { id: "cards", href: `/materials/${lectureId}`, label: t("gapcards.title") },
  ] as const;
  return (
    <nav aria-label={t("replay.tabs.label")} className={cn("flex flex-wrap items-end gap-x-2 border-b border-border", className)}>
      {tabs.map((tab) => (
        <Link
          key={tab.id}
          href={tab.href}
          aria-current={tab.id === current ? "page" : undefined}
          className={cn(
            "inline-flex min-h-11 items-center px-3 font-semibold",
            tab.id === current ? "text-foreground shadow-[inset_0_-3px_0_var(--primary)]" : "text-muted hover:text-foreground",
          )}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
