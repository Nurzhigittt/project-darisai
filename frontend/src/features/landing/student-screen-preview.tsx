"use client";

import { ShieldCheck } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { SignalButton, type SignalVisualState } from "@/components/ui/signal-button";
import { StatusIndicator } from "@/components/ui/status-indicator";
import { useI18n } from "@/lib/i18n";

import styles from "./landing.module.css";

/** How long the example shows the check, then waits, before the button can be tried again. */
export const DEMO_ACCEPTED_MS = 1_400;
export const DEMO_COOLDOWN_MS = 6_000;

type Props = {
  course: string;
  topic: string;
  label: string;
  describedBy: string;
  /** Tells the lecturer's example screen whether a tap is showing. */
  onActiveChange: (active: boolean) => void;
};

/**
 * The student's lecture screen in miniature: the same status pill, title block, signal button,
 * label and privacy line as /s/[lectureId], drawn at phone width and scaled down. Nothing is sent;
 * the button runs the real accepted-then-cooldown sequence locally, with a shorter wait.
 */
export function StudentScreenPreview({ course, topic, label, describedBy, onActiveChange }: Props) {
  const { t } = useI18n();
  const [phase, setPhase] = useState<"ready" | "accepted" | "cooldown">("ready");
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const [now, setNow] = useState(0);
  const acceptedTimer = useRef<number | null>(null);

  useEffect(() => () => {
    if (acceptedTimer.current !== null) window.clearTimeout(acceptedTimer.current);
  }, []);

  useEffect(() => {
    if (phase !== "cooldown") return;
    const timer = window.setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (current >= cooldownUntil) {
        setPhase("ready");
        onActiveChange(false);
      }
    }, 250);
    return () => window.clearInterval(timer);
  }, [phase, cooldownUntil, onActiveChange]);

  function tap() {
    if (phase !== "ready") return;
    setPhase("accepted");
    onActiveChange(true);
    acceptedTimer.current = window.setTimeout(() => {
      const start = Date.now();
      setNow(start);
      setCooldownUntil(start + DEMO_COOLDOWN_MS);
      setPhase("cooldown");
    }, DEMO_ACCEPTED_MS);
  }

  const remaining = phase === "cooldown" ? Math.max(0, cooldownUntil - now) : 0;
  const state: SignalVisualState = phase;
  const caption =
    phase === "accepted" ? t("student.accepted") : phase === "cooldown" ? t("student.cooldown") : t("student.signalSupport");

  return (
    <div className={styles.studentWindow}>
      <p className={styles.studentLabel}>{label}</p>
      <div className={styles.phone}>
        <div className={styles.phoneScreen}>
          <div className="flex justify-end">
            <StatusIndicator state="ready" label={t("ws.ready")} />
          </div>
          <div className={styles.phoneHeader}>
            <p className={styles.phoneTitle}>{topic}</p>
            <p className="mt-2 flex flex-col items-center gap-1 text-sm text-muted">
              <span>{course}</span>
              <span className="font-semibold text-foreground">{t("student.live")}</span>
            </p>
          </div>
          <div className={`app-panel ${styles.phoneStage}`}>
            <SignalButton
              state={state}
              cooldownRemainingMs={remaining}
              cooldownTotalMs={DEMO_COOLDOWN_MS}
              onClick={tap}
              className="size-[236px]"
              describedBy={describedBy}
            />
            <p className={styles.phoneSupport} aria-live="polite">{caption}</p>
            <p className="mt-2 inline-flex items-center gap-2 text-xs text-muted">
              <ShieldCheck aria-hidden className="size-4 shrink-0 text-good" />
              {t("student.privacy")}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
