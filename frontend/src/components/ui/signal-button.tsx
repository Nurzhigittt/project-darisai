"use client";

import { Check, CircleQuestionMark, LoaderCircle, Pause, WifiOff, X } from "lucide-react";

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
  /** Extra classes for the circle, such as a fixed size where the button is shown in miniature. */
  className?: string;
  /** Id of text that explains the button, for example the caption of the landing example. */
  describedBy?: string;
};

const stateClasses: Record<SignalVisualState, string> = {
  connecting: "border-border bg-surface text-muted",
  // Palette greens only; the 2 px edge keeps at least 3:1 against the card in both themes.
  ready:
    "border-2 border-good bg-good-fill bg-[radial-gradient(circle_at_32%_18%,var(--good-fill-hi)_0%,var(--good-fill)_64%)] text-good-ink shadow-[0_14px_36px_-18px_rgb(var(--good-rgb)/0.55)] hover:brightness-[1.03] hover:shadow-[0_18px_44px_-18px_rgb(var(--good-rgb)/0.6)]",
  // Sending, accepted and cooldown stay in the green family, so one tap never flashes another colour.
  sending: "border-2 border-good/60 bg-good-soft text-good-ink",
  accepted: "border-2 border-good bg-good-soft text-good-ink",
  // The edge is drawn by the cooldown ring instead of a border.
  cooldown: "border-2 border-transparent bg-good-soft text-good-ink",
  // Offline still takes the tap: the signal waits in a local queue for the connection.
  offline: "border-2 border-dashed border-good bg-good-soft text-good-ink",
  paused: "border-ripple-attention/40 bg-ripple-attention/20 text-foreground",
  ended: "border-border bg-surface text-muted",
  error: "border-danger/50 bg-danger-soft text-foreground",
};

export function SignalButton({
  state,
  cooldownRemainingMs = 0,
  cooldownTotalMs = 15_000,
  onClick,
  disabled,
  className,
  describedBy,
}: Props) {
  const { t } = useI18n();
  const label =
    state === "sending"
      ? t("student.sending")
      : state === "accepted"
        ? t("student.accepted")
        : state === "cooldown"
          ? t("student.readyAgain", { seconds: Math.max(1, Math.ceil(cooldownRemainingMs / 1000)) })
          : state === "offline"
            ? t("student.signalOffline")
            : state === "paused"
              ? t("student.paused")
              : state === "ended"
                ? t("student.ended")
                : state === "error"
                  ? t("errors.generic")
                  : state === "connecting"
                    ? t("common.connecting")
                    : t("student.signal");
  const interactive = (state === "ready" || state === "offline") && !disabled;
  // The share of the cooldown still to wait: the ring shows it and shrinks to nothing.
  const remaining =
    state === "cooldown"
      ? Math.max(0, Math.min(1, cooldownRemainingMs / Math.max(1, cooldownTotalMs)))
      : 0;
  const icon =
    state === "sending" || state === "connecting" ? (
      <LoaderCircle aria-hidden className="size-12 animate-spin motion-reduce:animate-none" />
    ) : state === "accepted" ? (
      <Check aria-hidden className="size-16 motion-safe:animate-pop" strokeWidth={2.25} />
    ) : state === "cooldown" ? (
      // The circle keeps the check and the draining ring; the seconds are counted in the caption under it.
      <Check aria-hidden className="size-16" strokeWidth={2.25} />
    ) : state === "offline" ? (
      <WifiOff aria-hidden className="size-12" />
    ) : state === "paused" ? (
      <Pause aria-hidden className="size-12" />
    ) : state === "ended" || state === "error" ? (
      <X aria-hidden className="size-12" />
    ) : (
      // A question mark, not a target: the button says "I don't understand", the same mark the landing example uses.
      <CircleQuestionMark aria-hidden className="size-24 motion-safe:animate-pop" strokeWidth={1.75} />
    );

  return (
    <div className="flex flex-col items-center">
      {/* The halo hugs the circle only, so it never runs under the label below. */}
      <div className="relative isolate">
      {state === "ready" ? (
        <span
          aria-hidden
          className="absolute -inset-3 -z-10 rounded-full bg-good/10 motion-safe:animate-breathe"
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
        // Not the disabled attribute: that would drop keyboard focus to the page while the
        // button is sending or cooling down. aria-disabled keeps focus here and the click guard
        // above ignores the press.
        aria-disabled={!interactive}
        aria-label={label}
        aria-describedby={describedBy}
        data-testid="signal-button"
        data-state={state}
        className={cn(
          "relative grid size-[min(66vw,286px)] touch-manipulation place-items-center rounded-full border",
          "transition-[transform,background-color,border-color,box-shadow,filter,color] duration-300 ease-out motion-reduce:transition-none",
          "focus-visible:outline-offset-[6px]",
          interactive ? "hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.97]" : "cursor-default",
          stateClasses[state],
          className,
        )}
      >
        {state === "cooldown" ? (
          <svg aria-hidden viewBox="0 0 100 100" className="absolute inset-[-2px] size-[calc(100%+4px)] -rotate-90">
            <circle cx="50" cy="50" r="48.5" fill="none" stroke="rgb(var(--good-rgb) / 0.18)" strokeWidth="3" />
            <circle
              data-testid="signal-cooldown-ring"
              cx="50"
              cy="50"
              r="48.5"
              fill="none"
              stroke="var(--good)"
              strokeWidth="3"
              strokeLinecap="round"
              pathLength={100}
              strokeDasharray="100"
              strokeDashoffset={String(100 - remaining * 100)}
              // The screen ticks four times a second; a matching linear transition makes the sweep continuous.
              className="transition-[stroke-dashoffset] duration-[250ms] ease-linear motion-reduce:transition-none"
            />
          </svg>
        ) : null}
        {/* The circle carries only the symbol; the words sit under it, where they never crowd the target. */}
        <span className="flex flex-col items-center gap-3 px-8 text-center">
          {icon}
          <span className="sr-only">{label}</span>
        </span>
      </button>
      </div>
      {/* Every state of a tap (ready, sending, received, counting down) is one line, so the caption never
          grows a line mid-countdown and nothing under it moves. Only the long offline and error notes wrap. */}
      <p
        aria-hidden
        data-testid="signal-caption"
        className={cn(
          "mt-6 text-center text-[clamp(1.125rem,4.8vw,1.6rem)] font-semibold leading-tight tabular-nums",
          state === "offline" || state === "error" ? "max-w-[18rem] text-balance" : "whitespace-nowrap",
        )}
      >
        {label}
      </p>
    </div>
  );
}
