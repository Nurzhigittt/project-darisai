"use client";

import { ArrowLeft, Clock3, ShieldCheck, WifiOff } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { AppHeader } from "@/components/app-header";
import { Breadcrumbs } from "@/components/shell/breadcrumbs";
import { Banner } from "@/components/ui/banner";
import { ErrorState } from "@/components/ui/error-state";
import { SignalButton, type SignalVisualState } from "@/components/ui/signal-button";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusIndicator } from "@/components/ui/status-indicator";
import { useI18n } from "@/lib/i18n";
import { isSignalTokenExpired } from "@/lib/storage/access";
import {
  addPendingSignal,
  allocateClientSeq,
  getSession,
  listConfirmedSignals,
  listPendingSignals,
  recordConfirmedSignal,
  removePendingSignal,
  setCooldownUntil,
  type ConfirmedSignal,
  type LocalSession,
} from "@/lib/storage/db";
import { formatOffset } from "@/lib/utils";
import { formatTime } from "@/lib/format-date";
import {
  DarisSocket,
  type HelloOkPayload,
  type LectureStatePayload,
  type SignalAckPayload,
  type WsEvent,
  type WsStatus,
} from "@/lib/ws/client";

import { LectureEnded, type OrbOrigin } from "./lecture-ended";
import styles from "./signal.module.css";

type Phase = "idle" | "sending" | "accepted" | "error";
type LectureStatus = "scheduled" | "live" | "paused" | "ended";

export function StudentLectureScreen({ lectureId }: { lectureId: string }) {
  const { t, locale } = useI18n();
  const [session, setSession] = useState<LocalSession | null>(null);
  const [loadingSession, setLoadingSession] = useState(true);
  const [wsStatus, setWsStatus] = useState<WsStatus>("idle");
  const [lectureStatus, setLectureStatus] = useState<LectureStatus>("scheduled");
  const [phase, setPhase] = useState<Phase>("idle");
  const [cooldownUntil, setCooldown] = useState(0);
  const [cooldownMs, setCooldownMs] = useState(15_000);
  const [now, setNow] = useState(() => Date.now());
  const [feedback, setFeedback] = useState<string | null>(null);
  const [history, setHistory] = useState<ConfirmedSignal[]>([]);
  const socketRef = useRef<DarisSocket | null>(null);
  const currentSeqRef = useRef<number | null>(null);
  const cooldownUntilRef = useRef(0);
  const eventHandlerRef = useRef<(event: WsEvent) => void>(() => {});
  const statusHandlerRef = useRef<(status: WsStatus) => void>(() => {});
  // The signal button's place when the lecture ends in front of the student, for the ended panel's entrance.
  const stageRef = useRef<HTMLDivElement>(null);
  const [orbOrigin, setOrbOrigin] = useState<OrbOrigin | null>(null);
  const captureOrigin = useCallback(() => {
    const button = stageRef.current?.querySelector<HTMLElement>("[data-testid='signal-button']");
    if (!button) return;
    const rect = button.getBoundingClientRect();
    if (rect.width > 0) setOrbOrigin({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, size: rect.width });
  }, []);

  const refreshHistory = useCallback(async () => {
    const items = await listConfirmedSignals(lectureId);
    setHistory(items);
  }, [lectureId]);

  const updateCooldown = useCallback(
    (epochMs: number) => {
      cooldownUntilRef.current = epochMs;
      setCooldown(epochMs);
      void setCooldownUntil(lectureId, epochMs);
    },
    [lectureId],
  );

  useEffect(() => {
    let active = true;
    async function load() {
      const stored = await getSession(lectureId);
      if (!active) return;
      setSession(stored);
      if (stored) {
        setLectureStatus(stored.lecture.status);
        setCooldown(stored.cooldownUntil || 0);
        cooldownUntilRef.current = stored.cooldownUntil || 0;
        if (isSignalTokenExpired(stored)) {
          setFeedback(t("student.passExpired"));
          setPhase("error");
        }
      }
      setLoadingSession(false);
      void refreshHistory();
    }
    void load();
    return () => {
      active = false;
    };
  }, [lectureId, refreshHistory, t]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, []);

  const handleSignalAck = useCallback(
    async (ack: SignalAckPayload) => {
      if (currentSeqRef.current !== ack.client_seq) return;
      if (ack.accepted || ack.duplicate) {
        await recordConfirmedSignal({
          id: `${lectureId}:${ack.client_seq}`,
          lectureId,
          clientSeq: ack.client_seq,
          offsetMs: ack.offset_ms,
          acceptedAt: new Date().toISOString(),
        });
        await refreshHistory();
        setPhase("accepted");
        setFeedback(t("student.acceptedBody"));
        updateCooldown(Date.now() + cooldownMs);
        window.setTimeout(() => setPhase("idle"), 1_600);
        currentSeqRef.current = null;
        return;
      }
      if (ack.reason === "cooldown") {
        updateCooldown(Date.now() + (ack.retry_after_ms ?? cooldownMs));
        setPhase("idle");
        setFeedback(t("student.tooSoon"));
      } else if (ack.reason === "duplicate") {
        setPhase("idle");
        setFeedback(t("student.signalNotCounted"));
      } else if (ack.reason === "stale_signal") {
        setPhase("error");
        setFeedback(t("student.signalExpired"));
      } else if (ack.reason === "not_live") {
        setPhase("idle");
        setFeedback(t("student.pausedBody"));
      } else if (ack.reason === "invalid_payload") {
        setPhase("error");
        setFeedback(t("errors.generic"));
      } else {
        setPhase("error");
        setFeedback(t("student.errorBody"));
      }
      currentSeqRef.current = null;
    },
    [cooldownMs, lectureId, refreshHistory, t, updateCooldown],
  );

  useEffect(() => {
    eventHandlerRef.current = (event: WsEvent) => {
      if (event.type === "hello_ok") {
        const payload = event.payload as unknown as HelloOkPayload;
        setLectureStatus(payload.lecture_status);
        setCooldownMs(payload.signal_cooldown_ms);
        setFeedback(null);
      } else if (event.type === "signal_ack") {
        void handleSignalAck(event.payload as unknown as SignalAckPayload);
      } else if (event.type === "lecture_state") {
        const payload = event.payload as unknown as LectureStatePayload;
        if (payload.status === "ended") captureOrigin();
        setLectureStatus(payload.status);
        if (payload.status === "ended") {
          setPhase("idle");
          setFeedback(t("student.endedBody"));
        } else {
          // "Your lecturer can see the room's signal" belongs to the state it was said in.
          setFeedback(null);
        }
      } else if (event.type === "error") {
        const payload = event.payload as { code?: string; message?: string };
        if (payload.code === "LECTURE_ENDED") {
          captureOrigin();
          setLectureStatus("ended");
        } else if (payload.code !== "RATE_LIMITED") {
          setFeedback(t("ws.error"));
        }
      }
    };
    statusHandlerRef.current = (status) => {
      setWsStatus(status);
    };
  }, [captureOrigin, handleSignalAck, t]);

  useEffect(() => {
    if (!session || session.lecture.status === "ended") return;
    if (isSignalTokenExpired(session)) return;
    const socket = new DarisSocket({
      url: session.wsUrl,
      lectureId,
      role: "student",
      token: session.signalToken,
      onEvent: (event) => eventHandlerRef.current(event),
      onStatus: (status) => statusHandlerRef.current(status),
    });
    socketRef.current = socket;
    socket.connect();
    return () => {
      socket.dispose();
      socketRef.current = null;
    };
  }, [lectureId, session]);

  useEffect(() => {
    if (wsStatus !== "ready" || !session) return;
    let cancelled = false;
    async function flush() {
      const pending = await listPendingSignals(lectureId);
      if (cancelled || pending.length === 0) return;
      const item = pending[0];
      if (!item) return;
      if (Date.now() - item.createdAt > 30_000) {
        await removePendingSignal(item.id);
        setFeedback(t("student.signalExpired"));
        return;
      }
      if (currentSeqRef.current !== null) return;
      currentSeqRef.current = item.clientSeq;
      setPhase("sending");
      const sent = socketRef.current?.sendStudentSignal(item.clientSeq, item.clientTsMs);
      if (!sent) {
        currentSeqRef.current = null;
        setPhase("idle");
      }
    }
    void flush();
    return () => {
      cancelled = true;
    };
  }, [lectureId, session, t, wsStatus]);

  async function submitSignal() {
    if (!session) return;
    setFeedback(null);
    let seq: number;
    try {
      seq = await allocateClientSeq(lectureId);
    } catch {
      setFeedback(t("student.errorBody"));
      setPhase("error");
      return;
    }
    const nowMs = Date.now();
    if (!socketRef.current?.sendStudentSignal(seq, nowMs)) {
      currentSeqRef.current = null;
      // One waiting signal is enough: a second tap while offline does not stack another.
      if ((await listPendingSignals(lectureId)).length > 0) {
        setFeedback(t("student.signalSaved"));
        return;
      }
      await addPendingSignal({
        id: `${lectureId}:${seq}`,
        lectureId,
        clientSeq: seq,
        createdAt: nowMs,
        clientTsMs: nowMs,
      });
      setPhase("idle");
      setFeedback(t("student.signalSaved"));
      return;
    }
    currentSeqRef.current = seq;
    setPhase("sending");
  }

  const cooldownRemaining = Math.max(0, cooldownUntil - now);
  let visualState: SignalVisualState = "ready";
  if (phase === "sending") visualState = "sending";
  else if (phase === "accepted") visualState = "accepted";
  else if (phase === "error") visualState = "error";
  else if (lectureStatus === "ended") visualState = "ended";
  else if (lectureStatus === "paused") visualState = "paused";
  // A dropped connection still takes the tap (it is queued); only the first connect waits.
  else if (wsStatus === "offline" || wsStatus === "closed" || wsStatus === "reconnecting") visualState = "offline";
  else if (wsStatus === "connecting" || wsStatus === "idle")
    visualState = "connecting";
  else if (cooldownRemaining > 0) visualState = "cooldown";

  const waiting = lectureStatus === "scheduled";
  const ended = lectureStatus === "ended";
  const connectionState =
    wsStatus === "ready"
      ? "ready"
      : wsStatus === "connecting" || wsStatus === "reconnecting"
        ? "connecting"
        : "offline";

  if (loadingSession) {
    return (
      <div className="app-page min-h-dvh">
        <AppHeader variant="minimal" />
        <main className="container-page py-12">
          <Skeleton className="h-8 w-40" />
          <Skeleton className="mt-6 h-16 w-3/4" />
          <Skeleton className="mx-auto mt-16 size-[min(72vw,18rem)] rounded-full" />
        </main>
      </div>
    );
  }

  if (!session) {
    return (
      <div className="app-page min-h-dvh">
        <AppHeader variant="minimal" />
        <main id="main" className="container-page py-12">
          <ErrorState
            headingLevel={1}
            title={t("student.noPass.title")}
            body={t("student.noPass.body")}
            action={
              <Link
                href="/#join"
                className="inline-flex min-h-11 items-center rounded-xl bg-primary px-5 py-2.5 font-semibold text-primary-foreground"
              >
                {t("join.cta")}
              </Link>
            }
          />
        </main>
      </div>
    );
  }

  return (
    // overflow-x: clip keeps the full-width op art from adding a sideways scroll, without a scroll container.
    <div className="app-page min-h-dvh overflow-x-clip">
      <AppHeader variant="minimal" />
      <main id="main" className={`container-page ${styles.main}`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* No way out mid-lecture: a stray tap on "Back" would drop the student out of the room. */}
          {ended ? (
            <Breadcrumbs items={[{ label: t("materials.title"), href: "/materials" }, { label: session.lecture.title || t("student.titleFallback") }]} />
          ) : waiting ? (
            <Link
              href="/"
              className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-muted hover:text-foreground"
            >
              <ArrowLeft aria-hidden className="size-4" />
              {t("common.back")}
            </Link>
          ) : null}
          <StatusIndicator
            className="ml-auto"
            state={ended ? "offline" : connectionState}
            label={
              ended
                ? t("ws.ended")
                : wsStatus === "ready"
                ? t("ws.ready")
                : wsStatus === "reconnecting"
                  ? t("ws.reconnecting")
                  : wsStatus === "connecting"
                    ? t("ws.connecting")
                    : t("ws.offline")
            }
          />
        </div>

        <div className={styles.lectureHeader}>
          <h1>
            {session.lecture.title || t("student.titleFallback")}
          </h1>
          {/* Course and status stack instead of sharing a separator that strands at a line end in longer locales. */}
          <p className="mt-2 flex flex-col items-center gap-1 text-sm text-muted">
            {session.lecture.course_title ? <span>{session.lecture.course_title}</span> : null}
            {ended ? (
              <span className="mt-1.5 inline-flex items-center gap-1.5 rounded-full bg-good-soft px-3 py-1 font-semibold text-good-ink">
                <span aria-hidden className="size-1.5 rounded-full bg-good" />
                {t("student.ended")}
              </span>
            ) : (
              <span className="font-semibold text-foreground">
                {waiting ? t("join.waiting") : lectureStatus === "paused" ? t("student.paused") : t("student.live")}
              </span>
            )}
          </p>
        </div>

        <div ref={stageRef} className={`${styles.stage} ${styles.stageArt}`}>
          {/* During the lecture and after it, quiet rings spread behind the button; not while waiting to start. */}
          {!waiting ? (
            <div aria-hidden data-testid="op-art" className={styles.opart}>
              <i className={styles.opartA} />
              <i className={styles.opartB} />
            </div>
          ) : null}
          {waiting ? (
            <div className="app-panel app-panel-mint px-6 py-16 text-center">
              <div className="mx-auto grid size-20 place-items-center rounded-full bg-primary-soft">
                <Clock3 aria-hidden className="size-9 text-primary" />
              </div>
              <h2 className="mt-6 text-2xl font-semibold">{t("student.waiting.title")}</h2>
              <p className="mx-auto mt-3 max-w-sm leading-7 text-muted">
                {t("student.waiting.body")}
              </p>
              {wsStatus === "offline" ? (
                <Banner tone="offline" className="mt-6 text-left">
                  {t("student.offline")}
                </Banner>
              ) : null}
            </div>
          ) : ended ? (
            <LectureEnded
              lectureId={lectureId}
              session={session}
              moments={new Set(history.map((item) => item.offsetMs)).size}
              origin={orbOrigin}
            />
          ) : (
            <div className={`app-panel ${styles.signalStage}`}>
              <SignalButton
                state={visualState}
                cooldownRemainingMs={cooldownRemaining}
                cooldownTotalMs={cooldownMs}
                onClick={submitSignal}
              />
              <p className={styles.support}>
                {lectureStatus === "paused" ? t("student.pausedBody") : t("student.signalSupport")}
              </p>
              {/* The one privacy line on this screen, next to the action it is about. The tap's
                  confirmation and the list of signals below do not repeat it. */}
              <p className="mt-2 inline-flex items-center gap-2 text-xs text-muted">
                <ShieldCheck aria-hidden className="size-4 shrink-0 text-good" />
                {t("student.privacy")}
              </p>
              {/* Room for two lines is kept from the start: the note after a tap wraps on a narrow phone,
                  and it must not push the page down while the caption counts. */}
              <div aria-live="polite" className="mt-3 min-h-10 max-w-md text-center leading-5">
                {feedback ? (
                  <p
                    className={
                      phase === "error"
                        ? "text-sm font-semibold text-danger"
                        : "text-sm font-semibold text-foreground"
                    }
                  >
                    {feedback}
                  </p>
                ) : cooldownRemaining > 0 ? (
                  <p className="text-sm text-muted">{t("student.cooldown")}</p>
                ) : null}
              </div>
            </div>
          )}
        </div>

        {/* My signals sit on the page itself, newest first: no button, no sheet to open. */}
        {!waiting && !ended ? (
          <section aria-labelledby="my-signals-heading" className={styles.mySignals} data-testid="my-signals">
            <h2 id="my-signals-heading" className="flex items-baseline justify-between gap-3">
              <span className="text-base font-semibold">{t("student.history")}</span>
              {history.length > 0 ? <span className="text-sm tabular-nums text-muted">{history.length}</span> : null}
            </h2>
            {history.length === 0 ? (
              <p className="mt-2 text-sm leading-6 text-muted">{t("student.historyEmpty")}</p>
            ) : (
              <ol className="mt-3 divide-y divide-border/70">
                {[...history].reverse().map((item) => (
                  <li key={item.id} className="flex items-baseline justify-between gap-4 py-2.5 motion-safe:animate-fade-up">
                    <span className="font-medium tabular-nums">
                      {t("student.historyEntry", { time: formatOffset(item.offsetMs) })}
                    </span>
                    <time dateTime={item.acceptedAt} className="text-xs tabular-nums text-muted">
                      {formatTime(item.acceptedAt, locale)}
                    </time>
                  </li>
                ))}
              </ol>
            )}
          </section>
        ) : null}

        <div className={styles.footer}>
          {wsStatus === "closed" && !ended ? (
            <p className="text-xs text-muted">{t("student.passExpired")}</p>
          ) : null}
          {wsStatus === "offline" && !ended ? (
            <p className="inline-flex items-center gap-1.5 text-xs text-muted">
              <WifiOff aria-hidden className="size-4" />
              {t("ws.offline")}
            </p>
          ) : null}
        </div>
      </main>

    </div>
  );
}
