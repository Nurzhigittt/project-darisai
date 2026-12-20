"use client";

import { Tabs } from "@/components/ui/tabs";
import type { Lecture } from "@/lib/api/client";
import { useI18n } from "@/lib/i18n";

export type LectureTab = "live" | "results" | "recs";

/**
 * Эфир, Итоги, Рекомендации. Results have data once the lecture has started;
 * recommendations only after it ends; the live view closes when it ends. A tab
 * without data is locked, and a line under the row says why.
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
  const base = `/lectures/${lectureId}`;
  return (
    <Tabs
      className={className}
      label={t("shell.tabs.label")}
      current={current}
      note={t(status === "scheduled" ? "shell.tabs.note.scheduled" : status === "ended" ? "shell.tabs.note.ended" : "shell.tabs.note.running")}
      tabs={[
        // An ended lecture's live view only redirects to its results, so the tab says it is closed.
        { id: "live", href: `${base}/live`, label: t("shell.tabs.live"), locked: status === "ended" },
        { id: "results", href: `${base}/results`, label: t("shell.tabs.results"), locked: status === "scheduled" },
        { id: "recs", href: `${base}/recommendations`, label: t("shell.tabs.recs"), locked: status !== "ended" },
      ]}
    />
  );
}
