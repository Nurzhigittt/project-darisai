"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";

import { useI18n } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n/dictionaries";
import { cn } from "@/lib/utils";

export type ReviewPreset = "day" | "three" | "week" | "custom";

const PRESET_DAYS: Record<Exclude<ReviewPreset, "custom">, number> = { day: 1, three: 3, week: 7 };
const QUICK_TIMES = ["12:00", "18:00", "23:59"];
const MAX_DAYS = 60;

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function addDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function withTime(day: Date, time: string): Date {
  const [hours, minutes] = time.split(":").map((part) => Number.parseInt(part, 10));
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), hours || 0, minutes || 0);
}

function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** When the review closes for a preset: the end of the day, that many days from today. */
export function presetClosesAt(preset: Exclude<ReviewPreset, "custom">, now = new Date()): Date {
  return withTime(addDays(startOfDay(now), PRESET_DAYS[preset]), "23:59");
}

export function formatClosing(date: Date, locale: Locale, weekday = false): string {
  return new Intl.DateTimeFormat(locale, {
    weekday: weekday ? "short" : undefined,
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

/**
 * How long students can review the lecture. Three presets, or a custom day from a month
 * calendar and a time, with the exact closing moment spelled out underneath.
 */
export function ReviewWindowField({
  value,
  onChange,
  now,
}: {
  value: Date;
  onChange: (next: Date, preset: ReviewPreset) => void;
  /** Today, injectable for tests. */
  now?: Date;
}) {
  const { t, tn, locale } = useI18n();
  const legendId = useId();
  const today = useMemo(() => startOfDay(now ?? new Date()), [now]);
  const [preset, setPreset] = useState<ReviewPreset>(() => {
    const match = (Object.keys(PRESET_DAYS) as Exclude<ReviewPreset, "custom">[]).find(
      (key) => presetClosesAt(key, today).getTime() === value.getTime(),
    );
    return match ?? "custom";
  });
  const [time, setTime] = useState(() => `${String(value.getHours()).padStart(2, "0")}:${String(value.getMinutes()).padStart(2, "0")}`);
  const [month, setMonth] = useState(() => new Date(value.getFullYear(), value.getMonth(), 1));
  // Checked against when the form opened; the server checks the real moment again on create.
  const [openedAt] = useState(() => Date.now());
  const past = value.getTime() <= openedAt;

  function choosePreset(next: ReviewPreset) {
    setPreset(next);
    if (next === "custom") {
      onChange(value, "custom");
      return;
    }
    const closes = presetClosesAt(next, today);
    setTime("23:59");
    setMonth(new Date(closes.getFullYear(), closes.getMonth(), 1));
    onChange(closes, next);
  }

  function chooseDay(day: Date) {
    onChange(withTime(day, time), "custom");
  }

  function chooseTime(next: string) {
    setTime(next);
    if (/^\d{2}:\d{2}$/.test(next)) onChange(withTime(value, next), "custom");
  }

  const daysAfter = Math.round((startOfDay(value).getTime() - today.getTime()) / 86_400_000);

  return (
    <fieldset className="min-w-0 space-y-3">
      <legend id={legendId} className="mb-2 text-sm font-semibold">{t("review.window")}</legend>
      <div role="radiogroup" aria-labelledby={legendId} className="flex rounded-xl border border-border bg-background/60 p-1">
        {(["day", "three", "week", "custom"] as ReviewPreset[]).map((key) => (
          <button
            key={key}
            type="button"
            role="radio"
            aria-checked={preset === key}
            onClick={() => choosePreset(key)}
            className={cn(
              "min-h-10 flex-1 rounded-lg px-3 font-display text-sm font-medium transition-colors",
              preset === key ? "bg-primary-soft text-primary-strong" : "text-muted hover:text-foreground",
            )}
          >
            {t(`review.window.${key}`)}
          </button>
        ))}
      </div>

      {preset === "custom" ? (
        <div className="grid overflow-hidden rounded-2xl border border-border sm:grid-cols-[17rem_minmax(0,1fr)]">
          <MonthCalendar
            month={month}
            onMonth={setMonth}
            selected={value}
            min={today}
            max={addDays(today, MAX_DAYS)}
            onPick={chooseDay}
            locale={locale}
            labels={{ prev: t("review.window.prevMonth"), next: t("review.window.nextMonth") }}
          />
          <div className="flex flex-col gap-3 border-border bg-background/40 p-4 max-sm:border-t sm:border-l">
            <label className="text-sm font-semibold" htmlFor={`${legendId}-time`}>{t("review.window.time")}</label>
            <input
              id={`${legendId}-time`}
              type="time"
              value={time}
              onChange={(event) => chooseTime(event.target.value)}
              className="min-h-12 w-full rounded-xl border border-control bg-surface px-3.5 font-display text-xl font-semibold tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            />
            <div className="flex flex-wrap gap-1.5">
              {QUICK_TIMES.map((quick) => (
                <button
                  key={quick}
                  type="button"
                  aria-pressed={time === quick}
                  onClick={() => chooseTime(quick)}
                  className={cn(
                    "min-h-9 rounded-lg border px-2.5 text-sm tabular-nums",
                    time === quick ? "border-primary/40 bg-primary-soft text-primary-strong" : "border-border hover:border-primary",
                  )}
                >
                  {quick}
                </button>
              ))}
            </div>
            <div className="mt-auto rounded-xl bg-primary-soft px-3 py-2.5 text-sm text-primary-strong" aria-live="polite">
              {t("review.window.closes")}
              <b className="block font-display text-[15px]">{formatClosing(value, locale, true)}</b>
              <span className="text-muted">
                {daysAfter <= 0
                  ? t("review.window.sameDay")
                  : t("review.window.after", { days: tn("groups.days", daysAfter) })}
              </span>
            </div>
          </div>
        </div>
      ) : (
        <p className="text-sm leading-6 text-muted">
          {t("review.window.until", { date: formatClosing(value, locale) })}
        </p>
      )}
      {past ? <p role="alert" className="text-sm text-danger">{t("review.window.past")}</p> : null}
    </fieldset>
  );
}

function MonthCalendar({
  month,
  onMonth,
  selected,
  min,
  max,
  onPick,
  locale,
  labels,
}: {
  month: Date;
  onMonth: (next: Date) => void;
  selected: Date;
  min: Date;
  max: Date;
  onPick: (day: Date) => void;
  locale: Locale;
  labels: { prev: string; next: string };
}) {
  const gridRef = useRef<HTMLDivElement>(null);
  const [focusDay, setFocusDay] = useState<Date | null>(null);
  const first = (month.getDay() + 6) % 7;
  const length = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const days = Array.from({ length }, (_, index) => new Date(month.getFullYear(), month.getMonth(), index + 1));
  const weekdays = useMemo(() => {
    const format = new Intl.DateTimeFormat(locale, { weekday: "short" });
    // 2024-01-01 was a Monday.
    return Array.from({ length: 7 }, (_, index) => format.format(new Date(2024, 0, 1 + index)));
  }, [locale]);
  const monthYear = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" }).format(month);
  // Only the first letter is raised: CSS capitalize would also turn Russian "г." into "Г.".
  const title = monthYear.charAt(0).toLocaleUpperCase(locale) + monthYear.slice(1);
  const dayLabel = new Intl.DateTimeFormat(locale, { day: "numeric", month: "long" });
  const prevAllowed = month > new Date(min.getFullYear(), min.getMonth(), 1);
  const nextAllowed = month < new Date(max.getFullYear(), max.getMonth(), 1);
  const tabDay = days.find((day) => sameDay(day, selected)) ?? days.find((day) => day >= min && day <= max) ?? min;

  useEffect(() => {
    if (!focusDay) return;
    const target = gridRef.current?.querySelector<HTMLButtonElement>(`[data-day="${focusDay.getDate()}"]`);
    target?.focus();
  }, [focusDay, month]);

  function move(day: Date, delta: number) {
    const next = addDays(day, delta);
    if (next < min || next > max) return;
    if (next.getMonth() !== month.getMonth()) onMonth(new Date(next.getFullYear(), next.getMonth(), 1));
    setFocusDay(next);
  }

  return (
    <div className="p-3.5">
      <div className="mb-1.5 flex items-center">
        <button type="button" aria-label={labels.prev} disabled={!prevAllowed} onClick={() => onMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))} className="grid size-9 place-items-center rounded-lg hover:bg-primary-soft disabled:opacity-40">
          <ChevronLeft aria-hidden className="size-4" />
        </button>
        <span className="flex-1 text-center font-display text-[15px] font-semibold" aria-live="polite">{title}</span>
        <button type="button" aria-label={labels.next} disabled={!nextAllowed} onClick={() => onMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))} className="grid size-9 place-items-center rounded-lg hover:bg-primary-soft disabled:opacity-40">
          <ChevronRight aria-hidden className="size-4" />
        </button>
      </div>
      <div aria-hidden className="grid grid-cols-7 text-center text-xs text-muted">
        {weekdays.map((name) => <span key={name}>{name}</span>)}
      </div>
      <div ref={gridRef} className="mt-0.5 grid grid-cols-7 gap-0.5">
        {Array.from({ length: first }, (_, index) => <span key={`pad-${index}`} />)}
        {days.map((day) => {
          const outside = day < min || day > max;
          const on = sameDay(day, selected);
          return (
            <button
              key={day.getDate()}
              type="button"
              data-day={day.getDate()}
              disabled={outside}
              tabIndex={sameDay(day, tabDay) ? 0 : -1}
              aria-pressed={on}
              aria-label={dayLabel.format(day)}
              onClick={() => onPick(day)}
              onKeyDown={(event) => {
                const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[event.key];
                if (step) {
                  event.preventDefault();
                  move(day, step);
                }
              }}
              className={cn(
                "h-9 rounded-lg text-sm tabular-nums",
                on ? "bg-primary font-semibold text-primary-foreground" : "hover:bg-primary-soft",
                sameDay(day, min) && !on && "ring-1 ring-inset ring-border",
                outside && "cursor-not-allowed text-muted/50 hover:bg-transparent",
              )}
            >
              {day.getDate()}
            </button>
          );
        })}
      </div>
    </div>
  );
}
