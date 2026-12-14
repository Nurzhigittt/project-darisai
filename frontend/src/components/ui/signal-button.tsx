"use client";

import { Check, LoaderCircle, Pause, WifiOff, X } from "lucide-react";

import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export type SignalVisualState =
  | "connecting"
  | "ready"
  | "sending"
  | "accepted"
  | "cooldown"
  | "offline"
  | "paused"
  | "ended"
  | "error";

type Props = {
  state: SignalVisualState;
  cooldownRemainingMs?: number;
  cooldownTotalMs?: number;
  onClick: () => void;
  disabled?: boolean;
};

const stateClasses: Record<SignalVisualState, string> = {
  connecting: "border-border bg-surface text-muted",
  ready:
    "border-ripple-low/60 bg-ripple-low bg-[radial-gradient(circle_at_32%_18%,#ddf8d6_0%,#a7e59a_48%,#7bcc6b_100%)] text-[#173d25] shadow-[0_18px_50px_-22px_var(--ripple-low),inset_0_2px_3px_#ffffff80] hover:brightness-105",
  sending: "border-primary/30 bg-primary text-primary-foreground",
  accepted: "border-positive/40 bg-positive text-[#102a1e]",
  cooldown: "border-border bg-surface-raised text-foreground",
  offline: "border-border bg-surface text-muted",
  paused: "border-ripple-attention/40 bg-ripple-attention/20 text-foreground",
  ended: "border-border bg-surface text-muted",
  error: "border-ripple-warm/40 bg-ripple-warm/10 text-foreground",
};

export function SignalButton({
  state,
  cooldownRemainingMs = 0,
  cooldownTotalMs = 15_000,
  onClick,
  disabled,
}: Props) {
  const { t } = useI18n();
  const label =
    state === "sending"
      ? t("student.sending")
      : state === "accepted"
        ? t("student.accepted")
        : state === "cooldown"
          ? t("student.cooldownShort")
          : state === "offline"
            ? t("student.offline")
            : state === "paused"
              ? t("student.paused")
              : state === "ended"
                ? t("student.ended")
                : state === "error"
                  ? t("errors.generic")
                  : state === "connecting"
                    ? t("common.connecting")
                    : t("student.signal");
  const interactive = state === "ready" && !disabled;
  const progress =
    state === "cooldown"
      ? Math.max(0, Math.min(1, cooldownRemainingMs / Math.max(1, cooldownTotalMs)))
      : 0;
  const circumference = 2 * Math.PI * 47;
  const icon =
    state === "sending" || state === "connecting" ? (
      <LoaderCircle aria-hidden className="size-12 animate-spin" />
    ) : state === "accepted" ? (
      <Check aria-hidden className="size-14" />
    ) : state === "offline" ? (
      <WifiOff aria-hidden className="size-12" />
    ) : state === "paused" ? (
      <Pause aria-hidden className="size-12" />
    ) : state === "ended" || state === "error" ? (
      <X aria-hidden className="size-12" />
    ) : (
      <span
        aria-hidden
        className="relative flex size-24 items-center justify-center rounded-full border-2 border-current/25"
      >
        <span className="size-14 rounded-full border-2 border-current/40" />
        <span className="absolute size-6 rounded-full bg-current" />
      </span>
    );

  return (
    <div className="relative isolate flex flex-col items-center">
      {state === "ready" ? (
        <span
          aria-hidden
          className="absolute -inset-4 -z-10 rounded-full border border-ripple-low/15 bg-ripple-low/5 motion-safe:animate-breathe"
        />
      ) : null}
      <button
        type="button"
        onClick={() => {
          if (!interactive) return;
          if (typeof navigator !== "undefined" && "vibrate" in navigator) {
            try {
              navigator.vibrate?.(25);
            } catch {
              // Haptics are opportunistic; visual feedback is authoritative.
            }
          }
          onClick();
        }}
        disabled={!interactive}
        aria-disabled={!interactive}
        aria-label={label}
        data-testid="signal-button"
        data-state={state}
        className={cn(
          "relative grid size-[min(66vw,286px)] touch-manipulation place-items-center rounded-full border",
          "before:pointer-events-none before:absolute before:inset-2 before:rounded-full before:border before:border-white/25",
          "transition-[transform,background-color,box-shadow] duration-200",
          interactive ? "active:scale-[0.97]" : "cursor-default",
          stateClasses[state],
        )}
      >
        {state === "cooldown" ? (
          <svg
            aria-hidden
            viewBox="0 0 100 100"
            className="absolute inset-2 size-[calc(100%-1rem)] -rotate-90"
          >
            <circle
              cx="50"
              cy="50"
              r="47"
              fill="none"
              stroke="var(--border)"
              strokeWidth="2.5"
            />
            <circle
              cx="50"
              cy="50"
              r="47"
              fill="none"
              stroke="var(--primary)"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={circumference * (1 - progress)}
              className="transition-[stroke-dashoffset] duration-300"
            />
          </svg>
        ) : null}
        {/* The circle carries only the symbol; the words sit under it, where they never crowd the target. */}
        <span className="flex flex-col items-center gap-3 px-8 text-center">
          {icon}
          <span className="sr-only">{label}</span>
          {state === "cooldown" && cooldownRemainingMs > 0 ? (
            <span className="text-base font-semibold tabular-nums opacity-80">
              {Math.ceil(cooldownRemainingMs / 1000)}
              {t("common.secondShort")}
            </span>
          ) : null}
        </span>
      </button>
      <p
        aria-hidden
        className="mt-6 max-w-[18rem] text-balance text-center text-[clamp(1.25rem,4.8vw,1.6rem)] font-bold leading-tight tracking-[-0.03em]"
      >
        {label}
      </p>
    </div>
  );
}
