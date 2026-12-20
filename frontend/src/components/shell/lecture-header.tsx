"use client";

import { Breadcrumbs } from "@/components/shell/breadcrumbs";
import { Tabs } from "@/components/ui/tabs";
import { formatDate } from "@/lib/format-date";
import { useI18n } from "@/lib/i18n";
import { hasValidReplayAccess } from "@/lib/storage/access";
import type { LocalSession } from "@/lib/storage/db";

/**
 * The top of a past lecture's two pages, the same on both: the path back to My materials, the
 * lecture's title, its course, date and review status in one line, and the two tabs with counts.
 */
export function LectureHeader({
  lectureId,
  session,
  current,
  moments,
  cards,
  now,
  fallbackTitle,
}: {
  lectureId: string;
  session: LocalSession | null;
  current: "review" | "cards";
  moments?: number;
  cards?: number;
  now: number;
  fallbackTitle: string;
}) {
  const { t, tn, locale } = useI18n();
  const title = session?.lecture.title || fallbackTitle;
  const open = hasValidReplayAccess(session, now);
  const tabs = [
    { id: "review", href: `/materials/${lectureId}/review`, label: t("study.tabs.review"), count: moments === undefined ? null : tn("study.moments", moments) },
    { id: "cards", href: `/materials/${lectureId}/cards`, label: t("study.tabs.cards"), count: cards === undefined ? null : String(cards) },
  ];
  return (
    <div>
      <Breadcrumbs items={[{ label: t("materials.title"), href: "/materials" }, { label: title }]} />
      <h1 className="mt-4 break-words font-display text-[2rem] font-semibold tracking-tight sm:text-4xl">{title}</h1>
      {session ? (
        <p className="mt-2 flex flex-wrap items-center gap-x-3.5 gap-y-2 text-[15px] text-muted">
          {session.lecture.course_title ? <><span>{session.lecture.course_title}</span><span aria-hidden>·</span></> : null}
          <time dateTime={session.joinedAt} className="tabular-nums">{formatDate(session.joinedAt, locale, { year: true, time: true })}</time>
          <span aria-hidden>·</span>
          {open ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-good-soft px-2.5 py-0.5 text-[13px] font-semibold text-good-ink">
              <span aria-hidden className="size-[7px] rounded-full bg-good" />
              {t("study.lecture.openUntil", { date: formatDate(session.replayTokenExpiresAt, locale, { time: true }) })}
            </span>
          ) : (
            <span className="inline-flex rounded-full bg-neutral-soft px-2.5 py-0.5 text-[13px] font-semibold text-muted-strong">{t("study.lecture.closed")}</span>
          )}
        </p>
      ) : null}
      <Tabs className="mt-6" label={t("replay.tabs.label")} current={current} tabs={tabs} />
    </div>
  );
}
