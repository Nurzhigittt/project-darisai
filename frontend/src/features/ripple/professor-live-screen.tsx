"use client";

import { Clock3, Expand, Pause, Play, Square } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { AppHeader } from "@/components/app-header";
import { DocumentTitle } from "@/components/document-title";
import { Breadcrumbs } from "@/components/shell/breadcrumbs";
import { LectureTabs } from "@/components/shell/lecture-tabs";
import { SessionGuide } from "@/components/shell/session-guide";
import { Badge } from "@/components/ui/badge";
import { Banner } from "@/components/ui/banner";
import { Button, buttonClasses } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { ErrorState } from "@/components/ui/error-state";
import { Kbd } from "@/components/ui/kbd";
import { QRCodePanel } from "@/components/ui/qr-code-panel";
import {
  RippleOrb,
  type RippleAvailability,
  type RippleState,
} from "@/components/ui/ripple-orb";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusIndicator } from "@/components/ui/status-indicator";
import { useToast } from "@/components/ui/toast";
import { JoinCode } from "@/components/ui/join-code";
import {
  api,
  ApiError,
  type Lecture,
} from "@/lib/api/client";
import type { ProfessorSession } from "@/lib/auth/professor";
import { useProfessorSession } from "@/lib/hooks/use-professor-session";
import { useI18n } from "@/lib/i18n";
import { formatDuration } from "@/lib/utils";
import {
  DarisSocket,
  type HelloOkPayload,
  type LectureStatePayload,
  type RipplePayload,
  type WsEvent,
  type WsStatus,
} from "@/lib/ws/client";

import styles from "./live.module.css";

type RippleView = {
  state: RippleState;
  availability: RippleAvailability;
  intensity: number;
  statusLabel: string;
  active: number;
  unique: number;
  threshold: number;
  windowMs: number;
};

const initialRipple: RippleView = {
  state: "connected",
  availability: "connection_unavailable",
  intensity: 0,
  statusLabel: "connection_unavailable",
  active: 0,
  unique: 0,
  threshold: 3,
  windowMs: 20_000,
};

export function ProfessorLiveScreen({ lectureId }: { lectureId: string }) {
  const { t, tn } = useI18n();
  const router = useRouter();
  const { requireSession, expireSession, handleUnauthorized } = useProfessorSession();
  const { push } = useToast();
  const [session, setSession] = useState<ProfessorSession | null>(null);
  const [lecture, setLecture] = useState<Lecture | null>(null);
  const [lectureReady, setLectureReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  const [wsStatus, setWsStatus] = useState<WsStatus>("idle");
  const [ripple, setRipple] = useState<RippleView>(initialRipple);
  const [offsetMs, setOffsetMs] = useState(0);
  const [syncedAt, setSyncedAt] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [endOpen, setEndOpen] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const socketRef = useRef<DarisSocket | null>(null);
  const lectureRef = useRef<Lecture | null>(null);
  const eventRef = useRef<(event: WsEvent) => void>(() => {});
  const statusRef = useRef<(status: WsStatus) => void>(() => {});

  const handleApiFailure = useCallback(
    (caught: unknown) => {
      if (handleUnauthorized(caught)) return;
      // Server messages are English and technical; show a localized cause instead.
      if (caught instanceof ApiError && (caught.status === 404 || caught.status === 403 || caught.status === 422)) {
        setMissing(true);
        setError(t("prof.live.notFound"));
      } else {
        setError(t("prof.live.loadFailed"));
      }
    },
    [handleUnauthorized, t],
  );

  useEffect(() => {
    const activeSession = requireSession();
    if (!activeSession) return;
    setSession(activeSession);
    const accessToken = activeSession.accessToken;
    let cancelled = false;
    async function load() {
      setError(null);
      setMissing(false);
      setLoading(true);
      try {
        const result = await api.getLecture(accessToken, lectureId);
        if (cancelled) return;
        setLecture(result);
        lectureRef.current = result;
        setLectureReady(true);
        setOffsetMs(result.offset_ms);
        setSyncedAt(Date.now());
        if (result.status === "ended") router.replace(`/summary/${lectureId}`);
      } catch (caught) {
        if (!cancelled) handleApiFailure(caught);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [attempt, handleApiFailure, lectureId, requireSession, router]);

  useEffect(() => {
    lectureRef.current = lecture;
  }, [lecture]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    eventRef.current = (event: WsEvent) => {
      if (event.type === "hello_ok") {
        const payload = event.payload as unknown as HelloOkPayload;
        setOffsetMs(payload.offset_ms);
        setSyncedAt(Date.now());
        setLecture((current) =>
          current ? { ...current, status: payload.lecture_status } : current,
        );
      } else if (event.type === "ripple_update") {
        const payload = event.payload as unknown as RipplePayload;
        setRipple({
          state: payload.state,
          availability: payload.availability,
          intensity: payload.intensity,
          statusLabel: payload.status_label,
          active: payload.active_participants,
          unique: payload.unique_in_window,
          threshold: payload.threshold,
          windowMs: payload.window_ms,
        });
      } else if (event.type === "lecture_state") {
        const payload = event.payload as unknown as LectureStatePayload;
        setOffsetMs(payload.offset_ms);
        setSyncedAt(Date.now());
        setLecture((current) =>
          current ? { ...current, status: payload.status } : current,
        );
        if (payload.status === "ended") setEndOpen(false);
      } else if (event.type === "error") {
        // Server messages are English and technical; act on the code and say it in the reader's language.
        const payload = event.payload as { code?: string; message?: string };
        if (payload.code === "UNAUTHORIZED") {
          expireSession();
        } else if (payload.code === "LECTURE_ENDED") {
          // Reloading sends an ended lecture on to its results.
          setAttempt((value) => value + 1);
        } else {
          push({
            title: t("ws.error"),
            description: t(payload.code === "RATE_LIMITED" ? "prof.live.error.rateLimited" : "prof.live.error.connection"),
            tone: "error",
          });
        }
      }
    };
    statusRef.current = (status) => setWsStatus(status);
  }, [expireSession, push, t]);

  useEffect(() => {
    if (!session || !lectureReady || !lectureRef.current) return;
    if (lectureRef.current.status === "ended") return;
    if (new Date(session.expiresAt * 1000).getTime() <= Date.now()) {
      expireSession();
      return;
    }
    const socket = new DarisSocket({
      url: "",
      lectureId,
      role: "professor",
      token: session.accessToken,
      onEvent: (event) => eventRef.current(event),
      onStatus: (status) => statusRef.current(status),
    });
    socketRef.current = socket;
    socket.connect();
    return () => {
      socket.dispose();
      socketRef.current = null;
    };
  }, [expireSession, lectureId, lectureReady, session]);

  async function control(action: "start" | "pause" | "resume" | "end") {
    if (!session) return;
    setBusyAction(action);
    try {
      const response = await api.controlLecture(session.accessToken, lectureId, action);
      setOffsetMs(response.offset_ms);
      setSyncedAt(Date.now());
      setLecture((current) =>
        current ? { ...current, status: response.status, started_at: response.started_at, ended_at: response.ended_at } : current,
      );
      if (action === "end") {
        setEndOpen(false);
        router.push(`/summary/${lectureId}`);
      } else {
        push({
          title: t(
            action === "start"
              ? "prof.live.started"
              : action === "pause"
                ? "prof.live.paused"
                : "prof.live.resumed",
          ),
          tone: "success",
        });
      }
    } catch (caught) {
      if (handleUnauthorized(caught)) return;
      if (caught instanceof ApiError && caught.code === "INVALID_TRANSITION") {
        // Another tab or device changed the lecture first; reload to show where it is now.
        push({ title: t("prof.live.error.transition"), tone: "error" });
        setAttempt((value) => value + 1);
      } else if (caught instanceof ApiError && caught.status === 429) {
        push({ title: t("prof.live.error.rateLimited"), tone: "error" });
      } else if (caught instanceof ApiError) {
        push({ title: t("errors.generic"), tone: "error" });
      } else {
        push({ title: t("errors.network"), tone: "error" });
      }
    } finally {
      setBusyAction(null);
    }
  }

  // Shortcuts by physical key, so P, S and E work in the Kazakh and Russian layouts too.
  // End only opens its confirmation; nothing irreversible happens from a single key.
  // A layout effect swaps the listener in the same commit that updates the screen: a passive
  // effect runs later, so a key pressed in between reached the previous render's handler,
  // which could still see no lecture and ignore it.
  useLayoutEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.defaultPrevented || event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target;
      if (target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
      if (!lecture || endOpen || busyAction || document.querySelector("dialog[open]")) return;
      const running = lecture.status === "live" || lecture.status === "paused";
      if (event.code === "KeyP" && running) {
        event.preventDefault();
        void control(lecture.status === "live" ? "pause" : "resume");
      } else if (event.code === "KeyS") {
        event.preventDefault();
        router.push(`/p/${lectureId}/present`);
      } else if (event.code === "KeyE" && running) {
        event.preventDefault();
        setEndOpen(true);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (loading) {
    return (
      <div className="app-page min-h-dvh">
        <AppHeader variant="professor" current="lectures" />
        <main className="container-page grid gap-6 py-10 lg:grid-cols-2">
          <Skeleton className="h-[460px] w-full" />
          <Skeleton className="h-[460px] w-full" />
        </main>
      </div>
    );
  }

  if (!lecture || error) {
    return (
      <div className="app-page min-h-dvh">
        <AppHeader variant="professor" current="lectures" />
        <main id="main" className="container-page py-12">
          {/* A lecture that does not exist will not appear on retry; offer the way back instead. */}
          <ErrorState
            headingLevel={1}
            title={missing ? t("prof.live.notFoundTitle") : t("errors.generic")}
            body={error ?? t("errors.notFound")}
            action={
              missing ? (
                <Link href="/professor" className={buttonClasses()}>{t("prof.live.backToLectures")}</Link>
              ) : (
                <Button onClick={() => setAttempt((value) => value + 1)}>{t("common.retry")}</Button>
              )
            }
          />
        </main>
      </div>
    );
  }

  const live = lecture.status === "live";
  const paused = lecture.status === "paused";
  const scheduled = lecture.status === "scheduled";
  const elapsed = offsetMs + (live ? Math.max(0, now - syncedAt) : 0);
  const rippleAvailability: RippleAvailability =
    wsStatus === "ready" ? ripple.availability : "connection_unavailable";
  const connected = wsStatus === "ready";

  const controls = (
    <div className={styles.controlBar} data-fixed-bottom-bar role="group" aria-label={t("prof.live.controls")}>
      {scheduled ? (
        <Button onClick={() => void control("start")} loading={busyAction === "start"} size="lg">
          <Play aria-hidden className="size-5" />
          {t("prof.live.start")}
        </Button>
      ) : null}
      {live ? (
        <Button variant="secondary" onClick={() => void control("pause")} loading={busyAction === "pause"} size="lg" aria-keyshortcuts="P">
          <Pause aria-hidden className="size-5" />
          {t("prof.live.pause")}
          <Kbd>P</Kbd>
        </Button>
      ) : null}
      {paused ? (
        <Button onClick={() => void control("resume")} loading={busyAction === "resume"} size="lg" aria-keyshortcuts="P">
          <Play aria-hidden className="size-5" />
          {t("prof.live.resume")}
          <Kbd>P</Kbd>
        </Button>
      ) : null}
      {!scheduled && lecture.status !== "ended" ? (
        <Button variant="secondary" onClick={() => setEndOpen(true)} size="lg" data-testid="end-lecture" aria-keyshortcuts="E">
          <Square aria-hidden className="size-4" />
          {t("prof.live.end")}
          <Kbd>E</Kbd>
        </Button>
      ) : null}
      {lecture.status === "ended" ? (
        <Link href={`/summary/${lectureId}`} className={buttonClasses({ size: "lg" })}>
          {t("lectures.openResults")}
        </Link>
      ) : null}
    </div>
  );

  const qrPanel = (
    <QRCodePanel
      value={lecture.join_url}
      code={lecture.join_code}
      title={lecture.title}
      size={scheduled ? 170 : 150}
      showInstructions={false}
    />
  );

  return (
    <div className="app-page min-h-dvh">
      {/* The tab names the lecture and whether it has started, not a generic "Live lecture". */}
      {lecture.status !== "ended" ? <DocumentTitle text={t("meta.lectureState", { title: lecture.title, state: t(`meta.state.${lecture.status}`) })} /> : null}
      <AppHeader variant="professor" current="lectures" />

      {/* data-toast-top: on a laptop, notices appear at the top right, never over the orb's reading. */}
      <main id="main" className={`container-page ${styles.main}`} data-toast-top>
        <Breadcrumbs
          items={[
            { label: t("shell.nav.lectures"), href: "/professor" },
            ...(lecture.course_title ? [{ label: lecture.course_title, href: `/courses/${lecture.course_id}` }] : []),
            { label: lecture.title },
          ]}
        />
        <div className={styles.overview}>
          <div className="min-w-0">
            {/* While the lecture runs the title takes one line, so the room's state stays in the first view. */}
            <h1 className={scheduled || lecture.status === "ended" ? styles.title : `${styles.title} ${styles.titleRunning}`}
              title={scheduled || lecture.status === "ended" ? undefined : lecture.title}>{lecture.title}</h1>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Badge tone={live ? "positive" : paused ? "attention" : "primary"}>
                {t(`prof.live.badge.${lecture.status}`)}
              </Badge>
              <StatusIndicator
                state={connected ? "ready" : wsStatus === "connecting" ? "connecting" : "offline"}
                label={
                  connected
                    ? t("ws.ready")
                    : wsStatus === "reconnecting"
                      ? t("ws.reconnecting")
                      : t("ws.offline")
                }
              />
            </div>
          </div>
          <div className={styles.command}>
            <div className={styles.timer}>
              <Clock3 aria-hidden className="size-5 text-primary" />
              <p>
                <span className="sr-only">{t("prof.live.elapsed")}: </span>
                <span className="text-xl font-semibold tabular-nums">{formatDuration(elapsed)}</span>
              </p>
            </div>
            {controls}
          </div>
        </div>

        <LectureTabs lectureId={lectureId} current="live" status={lecture.status} className="mt-5 border-b border-border" />

        {!connected ? (
          <Banner tone="offline" className="mt-5">
            {t("prof.live.connectionLost")}
          </Banner>
        ) : null}

        <div className={styles.workspace}>
          <section className={`app-panel ${styles.orbStage}`} aria-label={t("prof.live.status")}>
            <RippleOrb
              state={ripple.state}
              availability={rippleAvailability}
              intensity={ripple.intensity}
              statusLabel={
                connected ? ripple.statusLabel : "connection_unavailable"
              }
              paused={paused}
              announce
              labelPlacement="above"
              meta={connected ? (
                <p className="mt-2 text-sm font-semibold tabular-nums" data-testid="ripple-connected">
                  {tn("prof.live.connected", ripple.active)}
                </p>
              ) : null}
            />
            {connected && !paused && t(`live.hint.${ripple.statusLabel}`) !== `live.hint.${ripple.statusLabel}` ? (
              <p className="mt-4 max-w-md text-center text-sm leading-6 text-muted">
                {t(`live.hint.${ripple.statusLabel}`)}
              </p>
            ) : null}
            <details className={styles.metrics}>
              <summary className="min-h-11 cursor-pointer content-center font-semibold">
                {t("prof.live.details")}
              </summary>
              <dl className="mt-2 grid grid-cols-3 gap-3 text-center">
                <div>
                  <dt className="text-xs text-muted">{t("prof.live.uniqueWindow", { seconds: Math.round(ripple.windowMs / 1000) })}</dt>
                  <dd data-testid="ripple-unique" className="mt-1 text-lg font-semibold tabular-nums">
                    {ripple.unique}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted">{t("prof.live.active")}</dt>
                  <dd data-testid="ripple-active" className="mt-1 text-lg font-semibold tabular-nums">
                    {ripple.active}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted">{t("prof.live.threshold")}</dt>
                  <dd className="mt-1 text-lg font-semibold tabular-nums">{ripple.threshold}</dd>
                </div>
              </dl>
              {/* How often the reading refreshes is a detail of the numbers, not of the room's state. */}
              <p className="mt-3 text-xs leading-5 text-muted">{t("prof.live.detailsNote")} {t("prof.live.updated")}</p>
            </details>
          </section>

          <section className={styles.aside} aria-labelledby="join-title">
            {/* Berry invites before the lecture; once students are in, a quiet code strip lets the orb lead. */}
            <div className={scheduled ? styles.invitation : `app-panel ${styles.codeStrip}`}>
              <h2 id="join-title">{t("prof.live.joinTitle")}</h2>
              {scheduled ? (
                <>
                  <p className="mt-1 text-sm leading-6">{t("prof.live.joinBody")}</p>
                  <div className="mt-4">{qrPanel}</div>
                </>
              ) : (
                <>
                  <p className={styles.compactCode}>
                    <span>{t("prof.live.code")}</span>
                    <strong className="font-display"><JoinCode code={lecture.join_code} /></strong>
                  </p>
                  <details className={styles.qrDetails}>
                    <summary>{t("prof.live.showQr")}</summary>
                    <div className="mt-4">{qrPanel}</div>
                  </details>
                </>
              )}
              <Link href={`/p/${lectureId}/present`} className={scheduled ? styles.presentButton : `${buttonClasses({ variant: "secondary" })} mt-4 w-full`} aria-keyshortcuts="S">
                <Expand aria-hidden className="size-4" />
                {t("live.showOnScreen")}
                <Kbd>S</Kbd>
              </Link>
            </div>
          </section>
        </div>

        {/* Before the first start, the whole arc of a session, at the moment it is about to begin. */}
        {scheduled ? <SessionGuide professorId={session?.professorId} defaultOpen className="mt-8" /> : null}
      </main>

      <Dialog
        open={endOpen}
        onClose={() => setEndOpen(false)}
        title={t("prof.live.confirmEndTitle")}
        description={t("prof.live.confirmEndBody")}
        footer={
          <>
            <Button variant="ghost" onClick={() => setEndOpen(false)} data-autofocus>
              {t("common.cancel")}
            </Button>
            <Button
              variant="danger"
              onClick={() => void control("end")}
              loading={busyAction === "end"}
              data-testid="confirm-end-lecture"
            >
              {busyAction === "end" ? t("prof.live.ending") : t("prof.live.end")}
            </Button>
          </>
        }
      />
    </div>
  );
}
