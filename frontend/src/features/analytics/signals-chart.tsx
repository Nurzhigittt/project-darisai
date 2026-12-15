"use client";

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

import type { Summary } from "@/lib/api/client";
import { useI18n } from "@/lib/i18n";

type Point = { minute: number; signals: number; unique: number; partialSeconds?: number };
type Band = { id: string; start: number; end: number };

const HEIGHT = 200;
const PAD = { top: 14, right: 14, bottom: 30, left: 34 };
const TICK_STEPS = [1, 2, 5, 10, 15, 20, 30, 60];

/** Every minute of the lecture, with zero where the server stored no bucket. */
export function minuteSeries(timeline: Summary["timeline"], durationMs: number): Point[] {
  const byMinute = new Map(timeline.map((item) => [item.minute, item]));
  const lastBucket = timeline.reduce((last, item) => Math.max(last, item.minute), 0);
  const total = Math.max(1, Math.ceil(durationMs / 60_000), lastBucket + 1);
  // The final minute of a lecture is usually cut short; its lower count is not a drop in signals.
  const remainderMs = durationMs % 60_000;
  const partialMinute = remainderMs > 0 && total === Math.ceil(durationMs / 60_000) ? total - 1 : -1;
  return Array.from({ length: total }, (_, minute) => {
    const item = byMinute.get(minute);
    const point: Point = { minute, signals: item?.signals ?? 0, unique: item?.unique ?? 0 };
    if (minute === partialMinute) point.partialSeconds = Math.max(1, Math.round(remainderMs / 1000));
    return point;
  });
}

/**
 * Where the time axis ends, in minutes: the real end of the lecture when its last
 * minute was cut short, otherwise the end of the last whole minute bucket. Points,
 * ticks and moment bands all share this one absolute scale.
 */
export function chartDomainEnd(points: Point[], durationMs: number): number {
  const last = points[points.length - 1];
  if (last?.partialSeconds !== undefined) return Math.max(durationMs, 1_000) / 60_000;
  return Math.max(1, points.length);
}

/** The x position of a minute bucket: the middle of the part of it the lecture lasted. */
export function bucketCentre(minute: number, domainEnd: number): number {
  return (minute + Math.min(minute + 1, domainEnd)) / 2;
}

function niceMax(value: number): number {
  if (value <= 4) return 4;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  for (const step of [1, 2, 2.5, 5, 10]) {
    const candidate = step * magnitude;
    if (candidate >= value) return Math.ceil(candidate);
  }
  return Math.ceil(value);
}

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(640);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const update = () => setWidth(Math.max(280, Math.round(element.getBoundingClientRect().width)));
    update();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return { ref, width };
}

/**
 * Signals per minute as one calm line, with the moments that may need an explanation
 * as rose bands behind it. Hover or arrow keys show the exact minute; the same numbers
 * are available as a table below.
 */
export function SignalsChart({ summary, highlight = null }: { summary: Summary; highlight?: string | null }) {
  const { t } = useI18n();
  const { ref, width } = useWidth<HTMLDivElement>();
  const gradientId = useId();
  const points = useMemo(() => minuteSeries(summary.timeline, summary.duration_ms), [summary]);
  const bands: Band[] = useMemo(
    () =>
      summary.clarification_moments.map((moment) => ({
        id: moment.cluster_id,
        start: moment.start_ms / 60_000,
        end: (moment.end_ms ?? summary.duration_ms) / 60_000,
      })),
    [summary],
  );
  const [active, setActive] = useState<number | null>(null);

  const total = points.length;
  const domainEnd = chartDomainEnd(points, summary.duration_ms);
  const plotW = width - PAD.left - PAD.right;
  const plotH = HEIGHT - PAD.top - PAD.bottom;
  const yMax = niceMax(Math.max(...points.map((point) => point.signals)));
  const xAt = (minute: number) => PAD.left + (Math.min(Math.max(minute, 0), domainEnd) / domainEnd) * plotW;
  const xOf = (index: number) => xAt(bucketCentre(index, domainEnd));
  const yOf = (value: number) => PAD.top + plotH - (value / yMax) * plotH;

  const path = (from: number, to: number) => points.slice(from, to + 1)
    .map((point, offset) => `${offset === 0 ? "M" : "L"}${xOf(from + offset).toFixed(1)},${yOf(point.signals).toFixed(1)}`).join(" ");
  const partial = points[total - 1]?.partialSeconds !== undefined && total > 1;
  // A partial final minute is drawn dashed so its lower count does not read as a real decline.
  const line = path(0, partial ? total - 2 : total - 1);
  const partialLine = partial ? path(total - 2, total - 1) : "";
  const area = `${path(0, total - 1)} L${xOf(total - 1).toFixed(1)},${yOf(0)} L${xOf(0).toFixed(1)},${yOf(0)} Z`;
  // Short lectures have too few points for a line to read; mark every minute.
  const showDots = total <= 12;
  // Ticks mark where each minute starts, on the same scale as the moment bands.
  const step = TICK_STEPS.find((candidate) => (plotW / domainEnd) * candidate >= 48) ?? 60;
  const xTicks = Array.from({ length: Math.floor(Math.max(0, domainEnd - 0.001) / step) + 1 }, (_, index) => index * step);
  const yTicks = [0, yMax / 2, yMax];

  function pick(event: PointerEvent<SVGRectElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    const minute = Math.floor(((event.clientX - box.left) / box.width) * domainEnd);
    setActive(Math.min(total - 1, Math.max(0, minute)));
  }

  function onKey(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight" && event.key !== "Home" && event.key !== "End") return;
    event.preventDefault();
    setActive((current) => {
      if (event.key === "Home") return 0;
      if (event.key === "End") return total - 1;
      const from = current ?? (event.key === "ArrowRight" ? -1 : total);
      return Math.min(total - 1, Math.max(0, from + (event.key === "ArrowRight" ? 1 : -1)));
    });
  }

  const current = active === null ? null : points[active];
  const tooltipLeft = active === null ? 0 : Math.min(Math.max(xOf(active), 90), width - 90);

  return (
    <div>
      <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted">
        <li className="flex items-center gap-2">
          <span aria-hidden className="h-0.5 w-5 rounded-full bg-signal" />
          {t("results.legendSignals")}
        </li>
        {bands.length > 0 ? (
          <li className="flex items-center gap-2">
            <span aria-hidden className="h-3 w-5 rounded-sm bg-moment/15 shadow-[inset_0_2px_0_rgb(var(--moment-rgb))]" />
            {t("results.legendMoment")}
          </li>
        ) : null}
      </ul>
      <div
        ref={ref}
        tabIndex={0}
        role="group"
        aria-label={`${t("results.chartTitle")}. ${t("results.chartAxis")}`}
        onKeyDown={onKey}
        onBlur={() => setActive(null)}
        className="relative mt-3 rounded-xl focus-visible:outline-2 focus-visible:outline-offset-4"
      >
        <svg width={width} height={HEIGHT} className="block overflow-visible" aria-hidden>
          <defs>
            <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="var(--signal)" stopOpacity="0.16" />
              <stop offset="100%" stopColor="var(--signal)" stopOpacity="0" />
            </linearGradient>
          </defs>
          {yTicks.map((tick) => (
            <g key={tick}>
              <line x1={PAD.left} x2={width - PAD.right} y1={yOf(tick)} y2={yOf(tick)} stroke="var(--border)" strokeDasharray={tick === 0 ? undefined : "3 4"} />
              <text x={PAD.left - 8} y={yOf(tick)} dy="0.35em" textAnchor="end" className="fill-muted text-[11px]">
                {Number.isInteger(tick) ? tick : tick.toFixed(1)}
              </text>
            </g>
          ))}
          {bands.map((band) => {
            // A moment chosen in the list above stands out; the others step back without disappearing.
            const chosen = highlight === band.id;
            const dimmed = highlight !== null && !chosen;
            const bandWidth = Math.max(3, xAt(band.end) - xAt(band.start));
            return (
              <g key={band.id} data-moment-band={band.id} data-highlighted={chosen || undefined} className="transition-opacity duration-200" opacity={dimmed ? 0.4 : 1}>
                <rect x={xAt(band.start)} y={PAD.top} width={bandWidth} height={plotH} fill="var(--moment)" fillOpacity={chosen ? 0.26 : 0.12} />
                {chosen ? <rect x={xAt(band.start)} y={PAD.top} width={bandWidth} height={plotH} fill="none" stroke="var(--moment)" strokeWidth={1.5} /> : null}
                <rect x={xAt(band.start)} y={PAD.top} width={bandWidth} height={3} rx={1.5} fill="var(--moment)" />
              </g>
            );
          })}
          <path d={area} fill={`url(#${gradientId})`} />
          <path d={line} fill="none" stroke="var(--signal)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          {partialLine ? <path d={partialLine} fill="none" stroke="var(--signal)" strokeWidth={2} strokeDasharray="4 4" strokeLinecap="round" /> : null}
          {showDots ? points.map((point, index) => (
            <circle key={point.minute} cx={xOf(index)} cy={yOf(point.signals)} r={total === 1 ? 5 : 3} fill="var(--signal)" stroke="var(--surface)" strokeWidth={1.5} />
          )) : null}
          {xTicks.map((minute) => (
            <text key={minute} x={xAt(minute)} y={HEIGHT - 10} textAnchor="middle" className="fill-muted text-[11px]">
              {minute}
            </text>
          ))}
          {current && active !== null ? (
            <g>
              <line x1={xOf(active)} x2={xOf(active)} y1={PAD.top} y2={PAD.top + plotH} stroke="var(--muted)" strokeOpacity="0.5" />
              <circle cx={xOf(active)} cy={yOf(current.signals)} r={5} fill="var(--signal)" stroke="var(--surface)" strokeWidth={2} />
            </g>
          ) : null}
          <rect
            x={PAD.left}
            y={PAD.top}
            width={plotW}
            height={plotH}
            fill="transparent"
            onPointerMove={pick}
            onPointerDown={pick}
            onPointerLeave={() => setActive(null)}
          />
        </svg>
        {current && active !== null ? (
          <div
            role="status"
            className="pointer-events-none absolute -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-xl border border-border bg-surface px-3 py-2 text-sm shadow-lift"
            style={{ left: tooltipLeft, top: Math.max(0, yOf(current.signals) - 12) }}
          >
            {t("results.tooltip", { minute: current.minute, signals: current.signals, unique: current.unique })}
            {current.partialSeconds !== undefined ? <span className="block text-xs text-muted">{t("results.partialMinute", { seconds: current.partialSeconds })}</span> : null}
          </div>
        ) : null}
        <p className="mt-1 text-center text-xs text-muted">{t("results.chartAxis")}</p>
        {partial ? <p className="mt-1 text-center text-xs text-muted">{t("results.partialNote", { seconds: points[total - 1]?.partialSeconds ?? 0 })}</p> : null}
      </div>
      <details className="mt-4 text-sm">
        <summary className="min-h-11 cursor-pointer content-center font-semibold text-primary">{t("results.table")}</summary>
        <div className="mt-2 max-h-72 overflow-auto rounded-xl border border-border">
          <table className="w-full text-left tabular-nums">
            <thead className="sticky top-0 bg-surface text-muted">
              <tr>
                <th scope="col" className="px-3 py-2 font-medium">{t("results.colMinute")}</th>
                <th scope="col" className="px-3 py-2 font-medium">{t("results.colSignals")}</th>
                <th scope="col" className="px-3 py-2 font-medium">{t("results.colUnique")}</th>
              </tr>
            </thead>
            <tbody>
              {points.map((point) => (
                <tr key={point.minute} className="border-t border-border">
                  <td className="px-3 py-1.5">{point.minute}{point.partialSeconds !== undefined ? <span className="ml-1 text-muted">({t("results.partialMinute", { seconds: point.partialSeconds })})</span> : null}</td>
                  <td className="px-3 py-1.5">{point.signals}</td>
                  <td className="px-3 py-1.5">{point.unique}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
