"use client";

import { ArrowRight, ChevronDown } from "lucide-react";
import Link from "next/link";
import { useId, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { isDocumentCitation } from "@/lib/api/client";
import { formatDate } from "@/lib/format-date";
import { useI18n } from "@/lib/i18n";
import { nextGapCardReview, type StoredGapCard } from "@/lib/storage/db";
import { cn, formatOffset } from "@/lib/utils";

import { cardStatus, type CardStatus } from "./card-status";

export type CardLecture = { id: string; title: string; reviewOpen: boolean };
type StatusFilter = CardStatus | "all";
type Rating = "good" | "again";

/**
 * The student's cards as a working list: filter by lecture, topic and status, open a card
 * in place, mark it Got it or Review again on the local Leitner schedule, and jump to its
 * moment in the lecture while that lecture's review is open.
 */
export function GapCardList({
  cards,
  lectures,
  lectureId,
  disabled = false,
  onRate,
}: {
  cards: StoredGapCard[];
  lectures: CardLecture[];
  /** Fixes the lecture and hides its filter (the lecture's Cards tab). */
  lectureId?: string;
  disabled?: boolean;
  onRate: (card: StoredGapCard, rating: Rating) => Promise<StoredGapCard | null>;
}) {
  const { t, locale } = useI18n();
  const ids = useId();
  const [lectureFilter, setLectureFilter] = useState("");
  const [topic, setTopic] = useState("");
  const [status, setStatus] = useState<StatusFilter>("review");
  const [open, setOpen] = useState<string | null>(null);
  // Cards marked in this view stay put until a filter changes, so nothing vanishes under the pointer.
  const [kept, setKept] = useState<ReadonlySet<string>>(new Set());
  // Read once per view and on each filter change, so render stays pure.
  const [now, setNow] = useState(() => Date.now());

  const lectureById = useMemo(() => new Map(lectures.map((lecture) => [lecture.id, lecture])), [lectures]);
  const scoped = cards.filter((card) => card.lectureId === (lectureId ?? (lectureFilter || card.lectureId)));
  const topics = [...new Set(scoped.map((card) => card.conceptTitle).filter((value): value is string => Boolean(value)))]
    .sort((a, b) => a.localeCompare(b, locale));
  const inTopic = scoped.filter((card) => !topic || card.conceptTitle === topic);
  const visible = inTopic.filter((card) => status === "all" || kept.has(card.id) || cardStatus(card, now) === status);
  const toReview = inTopic.filter((card) => cardStatus(card, now) === "review").length;

  function changeFilter(apply: () => void) {
    apply();
    setKept(new Set());
    setNow(Date.now());
  }

  async function rate(card: StoredGapCard, rating: Rating) {
    const updated = await onRate(card, rating);
    if (updated) setKept((current) => new Set(current).add(card.id));
  }

  const statuses: { value: StatusFilter; label: string }[] = [
    { value: "review", label: t("gapcards.status.review") },
    { value: "done", label: t("gapcards.status.done") },
    { value: "all", label: t("gapcards.status.all") },
  ];

  return (
    <div>
      <div className={cn("grid items-end gap-3", lectureId ? "sm:grid-cols-[minmax(0,1fr)_auto]" : "sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]")}>
        {lectureId ? null : (
          <Select label={t("gapcards.filter.lecture")} value={lectureFilter} onChange={(event) => changeFilter(() => { setLectureFilter(event.target.value); setTopic(""); })}>
            <option value="">{t("gapcards.filter.allLectures")}</option>
            {lectures.map((lecture) => <option key={lecture.id} value={lecture.id}>{lecture.title}</option>)}
          </Select>
        )}
        <Select label={t("gapcards.filter.topic")} value={topic} onChange={(event) => changeFilter(() => setTopic(event.target.value))}>
          <option value="">{t("gapcards.filter.allTopics")}</option>
          {topics.map((value) => <option key={value} value={value}>{value}</option>)}
        </Select>
        <div className="space-y-2">
          <p id={`${ids}-status`} className="text-sm font-semibold">{t("gapcards.filter.status")}</p>
          <div role="group" aria-labelledby={`${ids}-status`} className="inline-flex h-12 items-center gap-1 rounded-xl border border-control bg-surface p-1">
            {statuses.map((item) => (
              <button
                key={item.value}
                type="button"
                aria-pressed={status === item.value}
                onClick={() => changeFilter(() => setStatus(item.value))}
                className="h-full whitespace-nowrap rounded-lg px-3 text-sm font-medium text-muted hover:text-foreground aria-pressed:bg-primary-soft aria-pressed:font-semibold aria-pressed:text-primary-strong"
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <p className="mt-5 text-sm tabular-nums text-muted">{t("gapcards.summary", { review: toReview, total: inTopic.length })}</p>

      {visible.length === 0 ? (
        <p className="mt-3 border-y border-border py-8 text-center text-sm text-muted">{t("gapcards.noMatch")}</p>
      ) : (
        <ul className="mt-3 divide-y divide-border border-y border-border">
          {visible.map((card) => {
            const expanded = open === card.id;
            const bodyId = `${ids}-${card.id}`;
            const lecture = lectureById.get(card.lectureId);
            const done = cardStatus(card, now) === "done";
            return (
              <li key={card.id}>
                <button
                  type="button"
                  aria-expanded={expanded}
                  aria-controls={expanded ? bodyId : undefined}
                  onClick={() => setOpen(expanded ? null : card.id)}
                  className="flex w-full items-start gap-4 py-4 text-left outline-offset-2"
                >
                  <span className="min-w-0 flex-1">
                    <span data-card-question className="block break-words font-semibold leading-snug">{card.front}</span>
                    <span className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-sm text-muted">
                      {card.conceptTitle ? <span className="text-primary-strong">{card.conceptTitle}</span> : null}
                      {!lectureId && lecture ? <span>{lecture.title}</span> : null}
                      <span className="tabular-nums">{formatOffset(card.offsetMs)}</span>
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-2 pt-0.5 text-sm">
                    <span aria-hidden className={cn("size-2 rounded-full", done ? "bg-good" : "bg-primary")} />
                    <span className={done ? "text-muted" : "font-medium"}>
                      {done && card.review ? t("gapcards.backOn", { date: formatDate(card.review.dueAt, locale) }) : t("gapcards.status.review")}
                    </span>
                    <ChevronDown aria-hidden className={cn("size-4 text-muted transition-transform motion-reduce:transition-none", expanded && "rotate-180")} />
                  </span>
                </button>
                {expanded ? (
                  <div id={bodyId} className="pb-5">
                    <figure>
                      <figcaption className="mb-2 text-xs font-medium text-muted">{t("gapcards.quote")}</figcaption>
                      <blockquote className="whitespace-pre-wrap break-words border-l-2 border-primary/60 pl-4 leading-7">{card.quote}</blockquote>
                    </figure>
                    <p className="mt-3 text-sm tabular-nums text-muted">
                      {card.citation && isDocumentCitation(card.citation)
                        ? t("replay.pdfPage", { page: card.citation.page })
                        : <>{t("gapcards.timestamp")}: {formatOffset(card.citation?.start_ms ?? card.offsetMs)}{card.citation ? `–${formatOffset(card.citation.end_ms)}` : ""}</>}
                    </p>
                    {lecture?.reviewOpen ? (
                      <Link href={`/replay/${card.lectureId}#offset-${card.offsetMs}`} className="mt-1 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-primary">
                        {t("gapcards.jump", { time: formatOffset(card.offsetMs) })}<ArrowRight aria-hidden className="size-4" />
                      </Link>
                    ) : null}
                    <div className="mt-3 flex flex-wrap gap-3">
                      {(["good", "again"] as const).map((rating) => {
                        const name = t(rating === "good" ? "gapcards.gotIt" : "gapcards.again");
                        const interval = reviewInterval(card.review, rating, locale, now);
                        return (
                          <Button key={rating} size="sm" variant={rating === "good" ? "primary" : "secondary"} disabled={disabled || kept.has(card.id)} aria-label={`${name}, ${interval}`} onClick={() => void rate(card, rating)}>
                            <span>{name}</span>
                            <span className="text-xs font-normal opacity-80">{interval}</span>
                          </Button>
                        );
                      })}
                    </div>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** When the card comes back after this rating, from the same schedule that stores it. */
function reviewInterval(review: StoredGapCard["review"], rating: Rating, locale: string, now: number): string {
  const wait = Date.parse(nextGapCardReview(review, rating, now).dueAt) - now;
  const inDays = wait >= 86_400_000;
  const count = Math.round(wait / (inDays ? 86_400_000 : 60_000));
  // Browsers ship no Kazakh unit names and fall back to English ("1 day"), as with dates in format-date.
  if (locale === "kk") return `${count} ${inDays ? "күн" : "мин"}`;
  return new Intl.NumberFormat(locale, { style: "unit", unit: inDays ? "day" : "minute", unitDisplay: "short" }).format(count);
}
