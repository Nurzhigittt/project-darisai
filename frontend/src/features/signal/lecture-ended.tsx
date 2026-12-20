"use client";

import { ArrowRight, CircleCheck, CircleQuestionMark, Clock3 } from "lucide-react";
import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";

import { buttonClasses } from "@/components/ui/button";
import { formatDate } from "@/lib/format-date";
import { useI18n } from "@/lib/i18n";
import { hasValidReplayAccess } from "@/lib/storage/access";
import type { LocalSession } from "@/lib/storage/db";
import { cn } from "@/lib/utils";

/** Where the signal button stood when the lecture ended: the orb starts there and settles into the panel. */
export type OrbOrigin = { x: number; y: number; size: number };

// 0: the orb sits where the signal button was, still a question mark. 1: the rings burst and
// the mark turns into a check. 2: the orb moves into the panel and the rest of the panel arrives.
type Phase = 0 | 1 | 2;
type Motion = { dx: number; dy: number; scale: number; phase: Phase } | null;

const EASE = "cubic-bezier(.2,.8,.2,1)";
const ORB = 88;

function reducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * The ended lecture: how many moments the student marked, until when the review is open, and
 * one way on. When the lecture ends while the student watches, the green signal button turns
 * into the check at the top of this panel; under reduced motion the panel simply appears.
 */
export function LectureEnded({
  lectureId,
  session,
  moments,
  origin,
}: {
  lectureId: string;
  session: LocalSession;
  moments: number;
  origin: OrbOrigin | null;
}) {
  const { t, tn, locale } = useI18n();
  const [now] = useState(() => Date.now());
  const orbRef = useRef<HTMLDivElement>(null);
  const [motion, setMotion] = useState<Motion>(null);

  useLayoutEffect(() => {
    const orb = orbRef.current;
    if (!origin || !orb || reducedMotion()) return;
    const rect = orb.getBoundingClientRect();
    setMotion({
      dx: origin.x - (rect.left + rect.width / 2),
      dy: origin.y - (rect.top + rect.height / 2),
      scale: Math.max(1, origin.size / ORB),
      phase: 0,
    });
  }, [origin]);

  const started = motion !== null;
  useEffect(() => {
    if (!started) return;
    const timers = [
      window.setTimeout(() => setMotion((value) => value && { ...value, phase: 1 }), 350),
      window.setTimeout(() => setMotion((value) => value && { ...value, phase: 2 }), 950),
    ];
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [started]);

  const phase: Phase = motion?.phase ?? 2;
  const done = phase === 2;
  // The start pose is set without transitions: measuring the orb has already computed the panel's
  // resting styles, and a transition here would fade the panel out before it fades in.
  const tr = (props: string[], ms: number, delay: number) => motion && motion.phase > 0 ? props.map((prop) => `${prop} ${ms}ms ${EASE} ${delay}ms`).join(", ") : "none";
  const fade = (delay: number): CSSProperties => ({
    opacity: done ? 1 : 0,
    transform: done ? "none" : "translateY(14px)",
    transition: tr(["opacity", "transform"], 600, delay),
  });

  const open = hasValidReplayAccess(session, now);
  const expires = new Date(session.replayTokenExpiresAt).getTime();
  const joined = new Date(session.joinedAt).getTime();
  const left = Math.max(0, expires - now);
  const days = Math.floor(left / 86_400_000);
  const hours = Math.floor((left % 86_400_000) / 3_600_000);
  const minutes = Math.floor((left % 3_600_000) / 60_000);
  const span = expires - joined;
  const used = span > 0 && Number.isFinite(span) ? Math.min(1, Math.max(0.02, (now - joined) / span)) : 0.02;

  const heading = !open ? t("study.ended.closed") : moments ? tn("study.ended.marked", moments) : t("study.ended.none");
  const body = !open ? t("study.ended.closedBody") : moments ? t("study.ended.saved") : t("study.ended.noneBody");
  const review = open && moments > 0;

  return (
    <section
      data-testid="student-ended"
      aria-labelledby="ended-heading"
      className="relative isolate mx-auto flex w-full max-w-[640px] flex-col items-center gap-6 px-6 pb-9 pt-10 text-center sm:px-10"
    >
      <span
        aria-hidden
        className="app-panel app-panel-mint absolute inset-0 -z-10 rounded-[26px]"
        style={{ opacity: done ? 1 : 0, transform: done ? "none" : "scale(0.96)", transition: tr(["opacity", "transform"], 700, 250) }}
      />
      <div
        ref={orbRef}
        className="relative z-[2] size-[88px]"
        style={{
          transform: motion && !done ? `translate(${motion.dx}px, ${motion.dy}px) scale(${motion.scale})` : "none",
          transition: tr(["transform"], 950, 0),
        }}
      >
        {motion ? [6, 12].map((inset, at) => (
          <span
            key={inset}
            aria-hidden
            className={cn("absolute rounded-full border border-good/20 bg-good/5", phase === 0 ? "motion-safe:animate-breathe" : "animate-ring-burst")}
            style={{ inset: -inset, animationDelay: `${at * 120}ms` }}
          />
        )) : null}
        <span role="img" aria-label={t("study.ended.badge")} className="absolute inset-0 grid place-items-center rounded-full bg-good/15 text-good">
          <span
            aria-hidden
            className="absolute inset-0 rounded-full border border-good bg-[radial-gradient(circle_at_32%_18%,var(--good-fill-hi)_0%,var(--good-fill)_64%)] shadow-[0_6px_16px_-7px_rgb(var(--good-rgb)/0.7)]"
            style={{ opacity: done ? 0 : 1, transition: tr(["opacity"], 700, 250) }}
          />
          {motion ? (
            <CircleQuestionMark
              aria-hidden
              className="absolute size-11 text-good-ink"
              strokeWidth={1.6}
              style={{ opacity: phase === 0 ? 1 : 0, transform: phase === 0 ? "none" : "rotate(-90deg) scale(0.6)", transition: tr(["opacity", "transform"], 450, 0) }}
            />
          ) : null}
          <CircleCheck
            aria-hidden
            className="absolute size-10"
            strokeWidth={1.8}
            style={{ opacity: phase === 0 ? 0 : 1, transform: phase === 0 ? "rotate(90deg) scale(0.6)" : "none", transition: tr(["opacity", "transform"], 450, 0) }}
          />
        </span>
      </div>

      <div style={fade(150)}>
        <h2 id="ended-heading" className="font-display text-[1.75rem] font-semibold tracking-tight sm:text-3xl">{heading}</h2>
        <p className="mt-2 text-base text-muted-strong">{body}</p>
      </div>

      {open ? (
        <div style={fade(300)} className="flex w-full flex-col gap-3.5 rounded-[20px] border border-moment-soft bg-[linear-gradient(135deg,rgb(var(--wash-accent)/0.22),rgb(var(--surface-rgb)/0.96))] px-6 py-5 text-left">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
            <div className="min-w-0 flex-[1_1_13rem]">
              <p className="text-sm font-semibold text-moment-ink">{t("study.ended.until")}</p>
              <p className="mt-1 font-display text-[1.75rem] font-bold tracking-tight sm:text-3xl">
                <time dateTime={session.replayTokenExpiresAt}>{formatDate(session.replayTokenExpiresAt, locale, { time: true })}</time>
              </p>
            </div>
            <span className="inline-flex items-center gap-2 rounded-full border border-moment-soft bg-surface px-3.5 py-2 text-[15px] font-semibold text-moment-ink">
              <Clock3 aria-hidden className="size-4" />
              {days > 0 ? t("study.ended.leftDays", { days, hours }) : t("study.ended.leftHours", { hours, minutes })}
            </span>
          </div>
          <div aria-hidden className="h-1.5 overflow-hidden rounded-full bg-primary/10">
            <div
              className="h-full rounded-full bg-gradient-to-r from-primary to-primary-strong"
              style={{ width: `${done ? Math.round(used * 100) : 0}%`, transition: tr(["width"], 900, 600) }}
            />
          </div>
          <p className="text-sm leading-normal text-muted-strong">{t("study.ended.after")}</p>
        </div>
      ) : null}

      <div style={fade(450)} className="w-full">
        {review ? (
          <Link href={`/materials/${lectureId}/review`} className={cn(buttonClasses({ size: "xl" }), "w-full font-display font-semibold")}>
            {t("study.ended.cta")}<ArrowRight aria-hidden className="size-[18px]" />
          </Link>
        ) : (
          <Link href="/materials" className={cn(buttonClasses({ size: "xl", variant: open ? "primary" : "secondary" }), "w-full font-display font-semibold")}>
            {t("study.ended.materials")}<ArrowRight aria-hidden className="size-[18px]" />
          </Link>
        )}
      </div>
    </section>
  );
}
