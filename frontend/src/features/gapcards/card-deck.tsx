"use client";

import { ArrowLeft, ArrowRight, Check, Shuffle, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useId, useMemo, useState } from "react";

import { Select } from "@/components/ui/select";
import { isDocumentCitation } from "@/lib/api/client";
import { useI18n } from "@/lib/i18n";
import { nextGapCardReview, type StoredGapCard } from "@/lib/storage/db";
import { cn, formatOffset } from "@/lib/utils";

import { cardStatus, type CardStatus } from "./card-status";

export type CardLecture = { id: string; title: string; reviewOpen: boolean };
type StatusFilter = CardStatus | "all";
type Rating = "good" | "again";

/** A card's badge: never rated, last marked Review again, or last marked I know it. */
function badge(card: StoredGapCard): "new" | "again" | "know" {
  if (!card.review) return "new";
  return card.review.lastRating === "again" ? "again" : "know";
}

const badgeClass = {
  new: "bg-neutral-soft text-muted-strong",
  again: "bg-moment-soft text-moment-ink",
  know: "bg-good-soft text-good-ink",
} as const;

/**
 * Review cards as a deck: one card at a time, turned over to see the answer, marked
 * I know it or Review again on the local Leitner schedule, then the next card slides in.
 * Under the deck, the whole set as small cards that open in the deck.
 */
export function CardDeck({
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
  const [status, setStatus] = useState<StatusFilter>("all");
  // Cards marked in this view stay in the deck until a filter changes, so nothing vanishes mid-round.
  const [marks, setMarks] = useState<ReadonlyMap<string, Rating>>(new Map());
  const [order, setOrder] = useState<string[] | null>(null);
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [enter, setEnter] = useState<{ from: "left" | "right"; seq: number } | null>(null);
  // Read once per view and on each filter change, so render stays pure.
  const [now, setNow] = useState(() => Date.now());

  const lectureById = useMemo(() => new Map(lectures.map((lecture) => [lecture.id, lecture])), [lectures]);
  const scoped = cards.filter((card) => card.lectureId === (lectureId ?? (lectureFilter || card.lectureId)));
  const filtered = scoped.filter((card) => status === "all" || marks.has(card.id) || cardStatus(card, now) === status);
  const deck = order
    ? [...filtered].sort((a, b) => rank(order, a.id) - rank(order, b.id))
    : filtered;
  const total = deck.length;
  const position = total ? Math.min(index, total - 1) : 0;
  const current = deck[position];
  const known = [...marks.values()].filter((rating) => rating === "good").length;
  const again = marks.size - known;

  function changeFilter(apply: () => void) {
    apply();
    setMarks(new Map()); setOrder(null); setIndex(0); setFlipped(false); setEnter(null);
    setNow(Date.now());
  }

  const go = useCallback((step: number, target?: number) => {
    if (!total) return;
    const next = target ?? (position + step + total) % total;
    setIndex(next);
    setFlipped(false);
    setEnter((value) => ({ from: step < 0 ? "left" : "right", seq: (value?.seq ?? 0) + 1 }));
  }, [position, total]);

  async function mark(rating: Rating) {
    if (!current || disabled) return;
    const updated = await onRate(current, rating);
    if (!updated) return;
    setMarks((value) => new Map(value).set(current.id, rating));
    if (total > 1) go(1);
    else setFlipped(false);
  }

  function shuffle() {
    setOrder(shuffled(deck.map((card) => card.id)));
    go(1, 0);
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable='true'], [role='menu'], dialog")) return;
      if (event.key === "ArrowRight") { event.preventDefault(); go(1); }
      else if (event.key === "ArrowLeft") { event.preventDefault(); go(-1); }
      // Space on a focused button presses that button; on the page itself it turns the card.
      else if (event.key === " " && (!target || target === document.body)) { event.preventDefault(); setFlipped((value) => !value); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go]);

  const statuses: { value: StatusFilter; label: string }[] = [
    { value: "all", label: t("study.cards.filter.all") },
    { value: "review", label: t("study.cards.filter.review") },
    { value: "done", label: t("study.cards.filter.done") },
  ];

  const lecture = current ? lectureById.get(current.lectureId) : undefined;
  const citation = current?.citation;
  const source = citation && isDocumentCitation(citation) ? t("study.cards.page", { page: citation.page }) : null;

  return (
    <div>
      <div className="flex flex-wrap items-end gap-3">
        {lectureId ? null : (
          <div className="min-w-60 flex-[0_1_320px]">
            <Select label={t("gapcards.filter.lecture")} value={lectureFilter} onChange={(event) => changeFilter(() => setLectureFilter(event.target.value))}>
              <option value="">{t("gapcards.filter.allLectures")}</option>
              {lectures.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
            </Select>
          </div>
        )}
        <div className="space-y-2">
          <p id={`${ids}-status`} className="text-sm font-semibold">{t("study.cards.show")}</p>
          <div role="group" aria-labelledby={`${ids}-status`} className="inline-flex h-12 items-center gap-1 rounded-xl border border-control bg-surface p-1">
            {statuses.map((item) => (
              <button
                key={item.value}
                type="button"
                aria-pressed={status === item.value}
                onClick={() => changeFilter(() => setStatus(item.value))}
                className="h-full whitespace-nowrap rounded-[9px] px-3.5 text-sm font-medium text-muted hover:text-foreground aria-pressed:bg-primary-soft aria-pressed:text-primary"
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {!current ? (
        <p className="mt-6 rounded-[18px] border border-border bg-surface px-6 py-10 text-center text-sm text-muted">{t("study.cards.noMatch")}</p>
      ) : (
        <section aria-label={t("study.cards.region")} className="mt-6 flex flex-col items-center gap-5">
          <div className="flex w-full max-w-[840px] items-center gap-3 sm:gap-4">
            <span className="inline-flex items-center gap-2 rounded-full bg-moment-soft py-1.5 pl-1.5 pr-3 text-sm font-semibold text-moment-ink">
              <span className="grid h-[26px] min-w-[26px] place-items-center rounded-full bg-surface px-1 tabular-nums">{again}</span>
              <span className="max-sm:sr-only">{t("study.cards.again")}</span>
            </span>
            <span className="flex flex-1 flex-col items-center gap-2">
              <span className="font-display text-[15px] font-semibold tabular-nums" aria-live="polite">{t("study.cards.position", { n: position + 1, total })}</span>
              <span aria-hidden className="h-1 w-full overflow-hidden rounded-full bg-neutral-soft">
                <span className="block h-full rounded-full bg-primary transition-[width] duration-300 motion-reduce:transition-none" style={{ width: `${Math.round((100 * Math.min(marks.size, total)) / total)}%` }} />
              </span>
            </span>
            <span className="inline-flex items-center gap-2 rounded-full bg-good-soft py-1.5 pl-3 pr-1.5 text-sm font-semibold text-good-ink">
              <span className="max-sm:sr-only">{t("study.cards.know")}</span>
              <span className="grid h-[26px] min-w-[26px] place-items-center rounded-full bg-surface px-1 tabular-nums">{known}</span>
            </span>
          </div>

          <div className="relative mb-6 h-[400px] w-full max-w-[840px] sm:h-[440px]">
            <span aria-hidden className="absolute inset-x-12 -bottom-6 top-6 rounded-[28px] border border-border/60 bg-surface max-sm:inset-x-6" />
            <span aria-hidden className="absolute inset-x-6 -bottom-3 top-3 rounded-[28px] border border-border/60 bg-surface shadow-[0_6px_16px_rgb(var(--shadow-color)/0.06)] max-sm:inset-x-3" />
            <div
              key={`${current.id}:${enter?.seq ?? 0}`}
              className={cn(
                "absolute inset-0 [perspective:1600px]",
                enter && (enter.from === "left" ? "motion-safe:animate-card-in-left" : "motion-safe:animate-card-in-right"),
              )}
            >
              <div
                data-testid="card-flipper"
                data-flipped={flipped}
                className="absolute inset-0 transition-transform duration-[600ms] ease-[cubic-bezier(.3,.7,.25,1)] [transform-style:preserve-3d] motion-reduce:transition-none"
                style={{ transform: flipped ? "rotateX(180deg)" : "rotateX(0deg)" }}
              >
                <div aria-hidden={flipped} className="absolute inset-0 flex flex-col rounded-[28px] border border-border bg-surface px-6 py-6 shadow-[0_24px_48px_rgb(var(--shadow-color)/0.12)] [backface-visibility:hidden] sm:px-9 sm:py-7">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                    {current.conceptTitle ? <span className="rounded-full bg-primary-soft px-3 py-1 font-semibold text-primary">{current.conceptTitle}</span> : <span />}
                    <span className="text-muted">{lecture?.title ? `${lecture.title} · ` : ""}<span className="tabular-nums">{formatOffset(current.offsetMs)}</span></span>
                  </div>
                  <p className="flex flex-1 items-center justify-center overflow-y-auto break-words px-2 text-center font-display text-2xl font-semibold leading-tight tracking-tight sm:px-8 sm:text-4xl">{current.front}</p>
                  <p className="text-center text-sm leading-7 text-muted">
                    {t("study.cards.hintBefore")} <kbd className="rounded-md border border-border border-b-2 bg-surface-raised px-2 py-0.5 font-sans text-xs font-semibold">{t("study.cards.space")}</kbd>{t("study.cards.hintAfter")}
                  </p>
                </div>
                <div aria-hidden={!flipped} className="app-card-back absolute inset-0 flex flex-col rounded-[28px] px-6 pb-16 pt-6 [backface-visibility:hidden] [transform:rotateX(180deg)] sm:px-9 sm:pt-7">
                  <div className="flex items-center justify-between gap-4 text-sm">
                    <span className="font-semibold text-[var(--card-back-accent)]">{t("study.cards.answer")}</span>
                    <span className="truncate opacity-75">{current.front}</span>
                  </div>
                  <blockquote className="flex flex-1 items-center justify-center overflow-y-auto whitespace-pre-wrap break-words px-2 text-center text-lg leading-relaxed sm:px-8 sm:text-[26px]">{current.quote}</blockquote>
                  <p className="text-center text-sm tabular-nums opacity-75">
                    {t("study.cards.from", { time: formatOffset(citation && !isDocumentCitation(citation) ? citation.start_ms : current.offsetMs) })}
                    {source ? ` · ${source}` : ""}
                  </p>
                </div>
              </div>
            </div>
            <button
              type="button"
              aria-label={t("study.cards.flip")}
              aria-pressed={flipped}
              onClick={() => setFlipped((value) => !value)}
              className="absolute inset-0 z-[3] w-full rounded-[28px] bg-transparent focus-visible:outline-offset-4"
            />
            {flipped && lecture?.reviewOpen ? (
              <Link
                href={`/materials/${current.lectureId}/review#offset-${current.offsetMs}`}
                className="absolute inset-x-0 bottom-5 z-[4] mx-auto w-fit rounded-lg px-2 py-1.5 text-sm font-semibold text-[#FF99BF] underline underline-offset-4 motion-safe:animate-[fade-up_300ms_250ms_ease-out_both]"
              >
                {t("study.cards.openMoment")}
              </Link>
            ) : null}
          </div>

          <div className="grid w-full max-w-[840px] grid-cols-2 gap-3.5">
            {(["again", "good"] as const).map((rating) => {
              const name = t(rating === "good" ? "study.cards.know" : "study.cards.again");
              const interval = reviewInterval(current.review, rating, locale, now);
              return (
                <button
                  key={rating}
                  type="button"
                  disabled={disabled}
                  aria-label={`${name}, ${interval}`}
                  onClick={() => void mark(rating)}
                  className={cn(
                    "flex min-h-[60px] flex-wrap items-center justify-center gap-x-2.5 rounded-[18px] border-2 px-3 font-display text-[17px] font-semibold transition-[transform,filter] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-55",
                    // The signal button's calm green with dark green text: 4.5:1 or better in both themes.
                    rating === "good" ? "border-good bg-good-fill bg-[radial-gradient(circle_at_30%_0%,var(--good-fill-hi)_0%,var(--good-fill)_70%)] text-good-ink hover:brightness-[1.03]" : "border-moment-soft bg-surface text-moment-ink hover:bg-moment-soft/50",
                  )}
                >
                  {rating === "good" ? <Check aria-hidden className="size-5" strokeWidth={2.4} /> : <X aria-hidden className="size-5" strokeWidth={2.4} />}
                  <span>{name}</span>
                  <span className="font-sans text-xs font-medium">{interval}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1 rounded-[14px] bg-background p-1 text-sm text-muted-strong">
            <button type="button" aria-label={t("study.cards.prev")} onClick={() => go(-1)} className="grid h-10 min-w-10 place-items-center rounded-[10px] px-3 hover:text-foreground"><ArrowLeft aria-hidden className="size-[18px]" /></button>
            <span className="grid h-10 min-w-16 place-items-center rounded-[10px] bg-surface px-3 font-semibold tabular-nums text-foreground shadow-[0_1px_3px_rgb(var(--shadow-color)/0.14)]">{position + 1} / {total}</span>
            <button type="button" aria-label={t("study.cards.next")} onClick={() => go(1)} className="grid h-10 min-w-10 place-items-center rounded-[10px] px-3 hover:text-foreground"><ArrowRight aria-hidden className="size-[18px]" /></button>
            <span aria-hidden className="mx-1 h-[22px] w-px bg-border" />
            <button type="button" onClick={shuffle} disabled={total < 2} className="inline-flex h-10 items-center gap-2 rounded-[10px] px-3 font-medium hover:text-foreground disabled:opacity-50"><Shuffle aria-hidden className="size-4" />{t("study.cards.shuffle")}</button>
          </div>
        </section>
      )}

      {deck.length ? (
        <section aria-labelledby={`${ids}-set`} className="mt-12">
          <h2 id={`${ids}-set`} className="flex items-baseline gap-3 font-display text-[22px] font-semibold">{t("study.cards.set")}{" "}<span className="font-sans text-[15px] font-normal text-muted">{deck.length}</span></h2>
          <ul className="mt-4 grid grid-cols-[repeat(auto-fill,minmax(min(100%,300px),1fr))] gap-4">
            {deck.map((card, at) => {
              const kind = badge(card);
              return (
                <li key={card.id}>
                  <button
                    type="button"
                    aria-label={t("study.cards.openCard", { question: card.front })}
                    aria-current={at === position ? "true" : undefined}
                    onClick={() => { go(at < position ? -1 : 1, at); window.scrollTo?.({ top: 0, behavior: "smooth" }); }}
                    className={cn(
                      "flex h-full min-h-[200px] w-full flex-col gap-3 rounded-[20px] border bg-surface px-5 py-5 text-left shadow-[0_4px_14px_rgb(var(--shadow-color)/0.06)] hover:border-primary/60",
                      at === position ? "border-2 border-primary" : "border-border",
                    )}
                  >
                    <span className="flex w-full items-center justify-between text-[13px]">
                      <span className={cn("rounded-full px-2.5 py-0.5 font-semibold", badgeClass[kind])}>{t(`study.cards.status.${kind}`)}</span>
                      <span className="tabular-nums text-muted">{!lectureId && lectureById.get(card.lectureId) ? `${lectureById.get(card.lectureId)!.title} · ` : ""}{formatOffset(card.offsetMs)}</span>
                    </span>
                    <span data-card-question className="break-words font-display text-lg font-semibold leading-snug">{card.front}</span>
                    <span aria-hidden className="w-full border-t border-dashed border-border" />
                    <span className="line-clamp-3 break-words text-sm leading-normal text-muted-strong">{card.quote}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

/** A Fisher–Yates shuffle of a copy. */
function shuffled(ids: string[]): string[] {
  const out = [...ids];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

function rank(order: string[], id: string): number {
  const at = order.indexOf(id);
  return at < 0 ? order.length : at;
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
