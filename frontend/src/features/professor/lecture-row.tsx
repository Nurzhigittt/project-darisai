"use client";

import type { Lecture } from "@/lib/api/client";
import { useI18n } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n/dictionaries";
import { formatDate } from "@/lib/format-date";

export function statusKey(status: Lecture["status"]): string {
  return status === "scheduled"
    ? "lecture.scheduled"
    : status === "live"
      ? "lecture.live"
      : status === "paused"
        ? "lecture.paused"
        : "lecture.ended";
}

export function statusTone(status: Lecture["status"]): "positive" | "attention" | "primary" | "neutral" {
  return status === "live" ? "positive" : status === "paused" ? "attention" : status === "scheduled" ? "primary" : "neutral";
}

export function lectureMinutes(offsetMs: number): number {
  return Math.max(1, Math.round(offsetMs / 60_000));
}

/** When the lecture started (or was created); lists add the time, since two lectures can share a day. */
export function lectureDate(lecture: Lecture, locale: Locale, { time = false }: { time?: boolean } = {}): string {
  return formatDate(lecture.started_at ?? lecture.created_at, locale, { time });
}

/**
 * The Result column: how long the lecture ran and how many signals came in. The list
 * endpoint counts only people who signalled, not everyone who joined, so it says so.
 */
export function LectureResult({ lecture }: { lecture: Lecture }) {
  const { t, tn } = useI18n();
  if (lecture.status === "scheduled") return <span className="text-muted">{t("lectures.notStarted")}</span>;
  if (lecture.status !== "ended") {
    return <span className="text-muted">{tn("shell.count.signals", lecture.accepted_signals)}</span>;
  }
  const minutes = lecture.offset_ms < 60_000 ? t("shell.underMinute") : t("shell.minutes", { count: lectureMinutes(lecture.offset_ms) });
  if (lecture.accepted_signals === 0) {
    return (
      <span>
        <span className="font-semibold">{minutes}</span>
        <span className="mt-0.5 block text-muted">{t("lectures.quiet")}</span>
      </span>
    );
  }
  return (
    <span>
      <span className="font-semibold">
        {minutes} · {tn("shell.count.signals", lecture.accepted_signals)}
      </span>
      {lecture.unique_participants != null ? (
        <span className="mt-0.5 block text-muted">{t("lectures.senders", { count: lecture.unique_participants })}</span>
      ) : null}
    </span>
  );
}
