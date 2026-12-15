"use client";

import Link from "next/link";

import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/** The views of one course (lectures, memory, AI permissions): same underline tabs as a lecture. */
export function CourseTabs({ courseId, current }: { courseId: string; current: "lectures" | "history" | "autonomy" }) {
  const { t } = useI18n();
  const tabs = [
    { id: "lectures", href: `/courses/${courseId}`, label: t("course.tabs.lectures") },
    { id: "history", href: `/cohort/${courseId}`, label: t("course.tabs.history") },
    { id: "autonomy", href: `/courses/${courseId}/autonomy`, label: t("course.tabs.autonomy") },
  ] as const;
  return (
    <nav aria-label={t("course.tabs.label")} className="flex flex-wrap gap-2">
      {tabs.map((tab) => (
        <Link
          key={tab.id}
          href={tab.href}
          aria-current={tab.id === current ? "page" : undefined}
          className={cn(
            "inline-flex min-h-11 items-center px-3 font-semibold",
            tab.id === current
              ? "text-foreground shadow-[inset_0_-3px_0_var(--primary)]"
              : "text-muted hover:text-foreground",
          )}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
