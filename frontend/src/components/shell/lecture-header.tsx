"use client";

import Link from "next/link";

import { Breadcrumbs } from "@/components/shell/breadcrumbs";
import { formatDate } from "@/lib/format-date";
import { useI18n } from "@/lib/i18n";
import { hasValidReplayAccess } from "@/lib/storage/access";
import type { LocalSession } from "@/lib/storage/db";
import { cn } from "@/lib/utils";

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
    { id: "review", href: `/replay/${lectureId}`, label: t("study.tabs.review"), count: moments === undefined ? null : tn("study.moments", moments) },
    { id: "cards", href: `/materials/${lectureId}`, label: t("study.tabs.cards"), count: cards === undefined ? null : String(cards) },
  ] as const;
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
      <nav aria-label={t("replay.tabs.label")} className="mt-6 flex flex-wrap gap-1 border-b border-border">
        {tabs.map((tab) => (
          <Link
            key={tab.id}
            href={tab.href}
            aria-current={tab.id === current ? "page" : undefined}
            className={cn(
              "-mb-px inline-flex min-h-12 items-center gap-2 border-b-[3px] px-4 font-display text-base font-medium",
              tab.id === current ? "border-primary text-foreground" : "border-transparent text-muted hover:text-foreground",
            )}
          >
            {tab.label}{" "}
            {tab.count !== null ? <span className="rounded-full bg-neutral-soft px-2 py-0.5 text-[13px] font-semibold tabular-nums text-muted-strong">{tab.count}</span> : null}
          </Link>
        ))}
      </nav>
    </div>
  );
}
