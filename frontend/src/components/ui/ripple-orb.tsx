"use client";

import { useEffect, useId, useState, type ReactNode } from "react";

import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export type RippleState = "connected" | "rising" | "cluster" | "recovering";
export type RippleAvailability =
  | "ok"
  | "insufficient_participation"
  | "connection_unavailable";

type Props = {
  state: RippleState;
  availability: RippleAvailability;
  intensity: number;
  statusLabel: string;
  size?: "md" | "lg";
  /** The live screen prints the state as a large phrase beside the orb instead. */
  showLabel?: boolean;
  /** The lecture is paused: the orb rests and shows no room state. */
  paused?: boolean;
  /**
   * "above" puts the state phrase before the orb, so on a short laptop screen the reading
   * is in the first view even when the orb itself is not.
   */
  labelPlacement?: "above" | "below";
  /** One more line under the state phrase, such as the count of people connected. */
  meta?: ReactNode;
  /**
   * Tell screen readers when the room changes state. Only a state that has held for
   * a few seconds is spoken, so a flickering reading does not talk over the lecturer.
   */
  announce?: boolean;
};

const SETTLE_MS = 3000;

/** The text once it has stayed the same for `settleMs`; starts as the first value, so nothing is spoken on load. */
function useSettled(text: string, settleMs: number) {
  const [settled, setSettled] = useState(text);
  useEffect(() => {
    const id = window.setTimeout(() => setSettled(text), settleMs);
    return () => window.clearTimeout(id);
  }, [text, settleMs]);
  return settled;
}

// Few signals is green; more signals is a light rose; «an explanation may help» is the
// deep rose of the moments on the results chart. Berry stays for actions only.
const colorByState: Record<RippleState, string> = {
  connected: "var(--ripple-low)",
  rising: "var(--state-rising)",
  cluster: "var(--state-cluster)",
  recovering: "var(--ripple-low)",
};

export function RippleOrb({
  state,
  availability,
  intensity,
  statusLabel,
  size = "lg",
  showLabel = true,
  paused = false,
  announce = false,
  labelPlacement = "below",
  meta,
}: Props) {
  const { t } = useI18n();
  const gradientId = useId().replace(/:/g, "");
  const hatchId = `${gradientId}-hatch`;
  const unavailable = availability === "connection_unavailable";
  // Too few people is not calm: it is no reading at all, so it gets no state colour.
  const insufficient = !unavailable && availability === "insufficient_participation";
  const resting = unavailable || paused;
  const quiet = resting || insufficient;
  const color = unavailable || paused
    ? "var(--muted)"
    : insufficient
      ? "var(--control-border)"
      : colorByState[state];
  const label = unavailable
    ? t("ripple.connection_unavailable")
    : paused
      ? t("prof.live.paused")
      : insufficient
        ? t("ripple.insufficient_participation")
        : t(`ripple.${statusLabel}`);
  const spoken = useSettled(label, SETTLE_MS);
  const level = quiet ? 0 : Math.min(1, Math.max(0, intensity));
  const scale = 0.88 + level * 0.14;
  // The large orb also gives way to a short viewport, so the phrase and the orb fit together.
  const dimension = size === "lg" ? "size-[min(70vw,340px,max(220px,42dvh))]" : "size-48";
  const labelBlock = (
    <div className={cn("text-center", !showLabel && "sr-only")}>
      <p className="max-w-md text-balance text-[clamp(1.35rem,4vw,2rem)] font-bold leading-tight tracking-[-0.035em]">
        {label}
      </p>
      {meta}
    </div>
  );

  return (
    <div className="flex w-full flex-col items-center gap-5">
      {labelPlacement === "above" ? labelBlock : null}
      <div
        className={cn("relative grid place-items-center", dimension)}
        style={{ ["--ripple-color" as string]: color }}
        data-orb-state={unavailable ? "unavailable" : paused ? "paused" : insufficient ? "insufficient" : state}
        role="img"
        aria-label={t("ripple.aria", { label })}
      >
        <span
          aria-hidden
          className="absolute inset-[6%] rounded-full blur-3xl transition-opacity duration-700"
          style={{
            background: color,
            opacity: resting ? 0.06 : insufficient ? 0.1 : 0.18 + level * 0.32,
          }}
        />
        {!quiet ? (
          <>
            <span
              aria-hidden
              className="absolute inset-[12%] rounded-full border motion-safe:animate-ripple"
              style={{ borderColor: color, opacity: 0.28 }}
            />
            <span
              aria-hidden
              className="absolute inset-[22%] rounded-full border motion-safe:animate-ripple [animation-delay:1.2s]"
              style={{ borderColor: color, opacity: 0.2 }}
            />
          </>
        ) : null}
        <svg
          viewBox="0 0 200 200"
          className="absolute inset-0 size-full transition-transform duration-700 ease-out"
          style={{ transform: `scale(${resting ? 0.9 : scale})`, opacity: paused ? 0.55 : 1 }}
          aria-hidden
        >
          <defs>
            <radialGradient id={gradientId} cx="46%" cy="40%" r="62%">
              <stop offset="0%" stopColor="var(--surface)" stopOpacity="0.9" />
              <stop offset="58%" stopColor={color} stopOpacity="0.34" />
              <stop offset="100%" stopColor={color} stopOpacity="0.08" />
            </radialGradient>
            <pattern id={hatchId} width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <line x1="0" y1="0" x2="0" y2="7" stroke={color} strokeWidth="2.5" strokeOpacity="0.7" />
            </pattern>
          </defs>
          <circle cx="100" cy="100" r="92" fill={`url(#${gradientId})`} />
          <circle
            cx="100"
            cy="100"
            r="78"
            fill="none"
            stroke={color}
            strokeOpacity={resting ? 0.35 : 0.55}
            strokeDasharray={insufficient ? "3 5" : undefined}
            strokeWidth="1.5"
          />
          <circle
            cx="100"
            cy="100"
            r="58"
            fill="none"
            stroke={color}
            strokeOpacity="0.4"
            strokeWidth="1.2"
          />
          {insufficient ? (
            <circle cx="100" cy="100" r="34" fill={`url(#${hatchId})`} stroke={color} strokeWidth="1.5" />
          ) : paused ? (
            <g fill={color} fillOpacity="0.7">
              <rect x="86" y="80" width="9" height="40" rx="3" />
              <rect x="105" y="80" width="9" height="40" rx="3" />
            </g>
          ) : (
            <circle
              cx="100"
              cy="100"
              r="34"
              fill={color}
              fillOpacity={unavailable ? 0.22 : 0.72 + level * 0.22}
            />
          )}
        </svg>
      </div>
      {labelPlacement === "below" ? labelBlock : null}
      {announce ? (
        <p className="sr-only" aria-live="polite" aria-atomic="true" data-testid="ripple-announcement">
          {t("ripple.aria", { label: spoken })}
        </p>
      ) : null}
    </div>
  );
}
