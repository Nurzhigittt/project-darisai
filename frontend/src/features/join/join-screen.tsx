"use client";

import { ArrowLeft, ArrowRight, Check, Clock3, LockKeyhole, WifiOff } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";

import { AppHeader } from "@/components/app-header";
import { Badge } from "@/components/ui/badge";
import { Banner } from "@/components/ui/banner";
import { Button, buttonClasses } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { Input } from "@/components/ui/input";
import { StatusIndicator } from "@/components/ui/status-indicator";
import { Skeleton } from "@/components/ui/skeleton";
import { GroupChip } from "@/features/groups/group-chip";
import { api, ApiError, type GroupRef, type JoinPreview } from "@/lib/api/client";
import { isBrowserOnline, useOnlineStatus } from "@/lib/hooks/use-online-status";
import { useI18n } from "@/lib/i18n";
import { listSessions, saveSession, type LocalSession } from "@/lib/storage/db";
import { isJoinCodeComplete, normalizeJoinCode } from "@/lib/utils";

type ScreenState = "checking" | "ready" | "invalid" | "ended" | "offline" | "unavailable";

/** Seconds a student has to see that they tapped the wrong group before the lecture opens. */
export const CONFIRM_SECONDS = 5;

/** This device's own session for the lecture, when the student joined it here before. */
async function savedSessionFor(lectureId: string | null, code: string): Promise<LocalSession | null> {
  const sessions = await listSessions();
  const matches = sessions.filter((session) => (lectureId ? session.lectureId === lectureId : session.joinCode === code));
  return matches.sort((a, b) => b.joinedAt.localeCompare(a.joinedAt))[0] ?? null;
}

export function JoinScreen({ code }: { code: string }) {
  const { t } = useI18n();
  const router = useRouter();
  const normalized = normalizeJoinCode(code);
  const [state, setState] = useState<ScreenState>("checking");
  const [preview, setPreview] = useState<JoinPreview | null>(null);
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const online = useOnlineStatus();
  const [saved, setSaved] = useState<LocalSession | null>(null);
  const previewLectureId = preview?.lecture.id ?? null;
  const groups: GroupRef[] = preview?.lecture.groups ?? [];
  const choosing = groups.length > 1;
  const [pending, setPending] = useState<GroupRef | null>(null);
  const [seconds, setSeconds] = useState(CONFIRM_SECONDS);
  const lastTapped = useRef<string | null>(null);
  const groupList = useRef<HTMLUListElement>(null);

  // An ended lecture is a dead end only for a stranger: a student who joined it here gets its review.
  useEffect(() => {
    if (state !== "ended") return;
    let active = true;
    void savedSessionFor(previewLectureId, normalized).then((session) => { if (active) setSaved(session); });
    return () => { active = false; };
  }, [state, previewLectureId, normalized]);

  useEffect(() => {
    let active = true;
    async function load() {
      if (normalized.length !== 6) {
        setState("invalid");
        return;
      }
      if (!isBrowserOnline()) {
        setState("offline");
        return;
      }
      setState("checking");
      try {
        const result = await api.previewJoin(normalized);
        if (!active) return;
        setPreview(result);
        setState(result.joinable ? "ready" : "ended");
      } catch (caught) {
        if (!active) return;
        // Only an unreachable server is "offline"; a refusal or a server fault is said as such.
        if (!(caught instanceof ApiError) || caught.status === 0) setState("offline");
        else if (caught.status === 404) setState("invalid");
        else if (caught.status === 409) setState("ended");
        else setState("unavailable");
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [normalized, attempt]);

  function pick(group: GroupRef) {
    lastTapped.current = group.id;
    setJoinError(null);
    setSeconds(CONFIRM_SECONDS);
    setPending(group);
  }

  function cancelPick() {
    setPending(null);
    setSeconds(CONFIRM_SECONDS);
    // Back on the list, focus returns to the group that was tapped.
    window.requestAnimationFrame(() => {
      groupList.current?.querySelector<HTMLButtonElement>(`[data-group="${lastTapped.current ?? ""}"]`)?.focus();
    });
  }

  // The confirmation counts down once a second; at zero the student joins with that group.
  useEffect(() => {
    if (!pending || joining) return;
    if (seconds <= 0) {
      void join(pending.id);
      return;
    }
    const timer = window.setTimeout(() => setSeconds((value) => value - 1), 1_000);
    return () => window.clearTimeout(timer);
    // join is recreated each render; the countdown only depends on these.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending, seconds, joining]);

  async function join(groupId?: string) {
    if (!preview?.joinable) return;
    setJoining(true);
    setJoinError(null);
    try {
      const response = await api.join(normalized, groupId);
      const saved = await saveSession({
        lectureId: response.lecture.id,
        joinCode: normalized,
        signalToken: response.signal_token,
        replayToken: response.replay_token,
        lecture: response.lecture,
        wsUrl: response.ws_url,
        joinedAt: new Date().toISOString(),
        signalTokenExpiresAt: response.signal_token_expires_at,
        replayTokenExpiresAt: response.replay_token_expires_at,
        nextSeq: 1,
        cooldownUntil: 0,
      });
      if (!saved) {
        setJoinError(t("join.storageError"));
        setJoining(false);
        return;
      }
      router.replace(`/s/${response.lecture.id}`);
    } catch (caught) {
      // Server messages are English and technical; say what happened in the reader's language.
      if (caught instanceof ApiError && caught.code === "LECTURE_NOT_LIVE") setState("ended");
      else if (caught instanceof ApiError && (caught.code === "GROUP_REQUIRED" || caught.code === "GROUP_NOT_FOUND")) {
        // The lecture's groups changed since this page loaded: show the current list again.
        setPending(null);
        setJoinError(t("join.failed"));
        setAttempt((value) => value + 1);
      }
      else if (caught instanceof ApiError && caught.status === 0) setJoinError(t("errors.network"));
      else if (caught instanceof ApiError && caught.status === 429) setJoinError(t("join.rateLimited"));
      else setJoinError(t("join.failed"));
      // A failed join goes back to the group list with the error, instead of counting down again.
      setPending(null);
      setJoining(false);
    }
  }

  return (
    <div className="app-page">
      <AppHeader variant="minimal" />
      <main id="main" className="container-page grid min-h-[calc(100dvh-5.5rem)] place-items-center py-8 sm:py-12">
        <div className="w-full min-w-0 max-w-xl">
          <Link
            href="/"
            className="mb-6 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-muted hover:text-foreground"
          >
            <ArrowLeft aria-hidden className="size-4" />
            {t("common.back")}
          </Link>
          <div className="app-panel app-panel-rose p-5 sm:p-9">
            {/* Being online is the normal case and goes unsaid; only a lost connection shows its pill. */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <Badge tone="primary">
                <LockKeyhole aria-hidden className="size-3.5" />
                {t("join.title")}
              </Badge>
              {!online ? <StatusIndicator state="offline" label={t("common.offline")} /> : null}
            </div>

            {!online ? (
              <Banner tone="offline" className="mt-6">
                {t("join.offline.body")}
              </Banner>
            ) : null}

            {state === "checking" ? (
              <div className="mt-8 space-y-4" aria-busy="true">
                <Skeleton className="h-5 w-28" />
                <Skeleton className="h-12 w-4/5" />
                <Skeleton className="h-5 w-2/3" />
                <Skeleton className="h-12 w-full" />
                <p className="text-sm text-muted">{t("join.checking")}</p>
              </div>
            ) : null}

            {state === "invalid" ? (
              <div className="mt-8">
                <ErrorState
                  framed={false}
                  headingLevel={1}
                  title={t("join.invalid.title")}
                  body={t("join.invalid.body")}
                  action={<RetryCode initial={normalized} onSameCode={() => setAttempt((value) => value + 1)} />}
                />
              </div>
            ) : null}

            {state === "ended" ? (
              <div className="mt-8">
                <ErrorState
                  framed={false}
                  headingLevel={1}
                  title={t("join.expired.title")}
                  body={t(saved ? "join.expired.savedBody" : "join.expired.body")}
                  action={saved ? (
                    // The page's own back link stays above; the one action here is the review.
                    <Link href={`/replay/${saved.lectureId}`} className={buttonClasses()}>
                      {t("learning.replay")}
                      <ArrowRight aria-hidden className="size-4" />
                    </Link>
                  ) : (
                    <Link
                      href="/"
                      className="inline-flex min-h-11 items-center app-primary-button rounded-xl px-5 py-2.5 font-semibold text-primary-foreground"
                    >
                      {t("common.back")}
                    </Link>
                  )}
                />
              </div>
            ) : null}

            {state === "offline" ? (
              <div className="mt-8">
                <ErrorState
                  framed={false}
                  headingLevel={1}
                  title={t("join.offline.title")}
                  body={t("join.offline.body")}
                  action={
                    <Button onClick={() => setAttempt((value) => value + 1)}>
                      {t("common.retry")}
                    </Button>
                  }
                />
              </div>
            ) : null}

            {state === "unavailable" ? (
              <div className="mt-8">
                <ErrorState
                  framed={false}
                  headingLevel={1}
                  title={t("join.unavailable.title")}
                  body={t("join.unavailable.body")}
                  action={
                    <Button onClick={() => setAttempt((value) => value + 1)}>
                      {t("common.retry")}
                    </Button>
                  }
                />
              </div>
            ) : null}

            {state === "ready" && preview ? (
              <>
                <div className="mt-7 border-b border-border/70 pb-6">
                  <h1
                    data-testid="lecture-title"
                    className="type-page-title"
                  >
                    {preview.lecture.title}
                  </h1>
                  {preview.lecture.course_title ? (
                    <p className="mt-2 text-muted">{preview.lecture.course_title}</p>
                  ) : null}
                  {groups.length === 1 ? (
                    <p className="mt-3"><GroupChip label={groups[0]?.label ?? ""} /></p>
                  ) : null}
                  <p className="mt-4 inline-flex rounded-xl border border-primary/15 bg-surface/80 px-3 py-2 font-display text-sm font-semibold tabular-nums tracking-[0.22em] text-primary-strong">
                    {normalized}
                  </p>
                </div>
                {choosing && pending ? (
                  <ConfirmGroup
                    group={pending}
                    seconds={seconds}
                    joining={joining}
                    onYes={() => void join(pending.id)}
                    onCancel={cancelPick}
                  />
                ) : choosing ? (
                  <section className="mt-6" aria-labelledby="group-choice">
                    <h2 id="group-choice" className="text-lg font-semibold">{t("join.group.title")}</h2>
                    <p className="mt-1 text-sm leading-6 text-muted">{t("join.group.body")}</p>
                    <ul ref={groupList} className="mt-4 grid gap-2.5 sm:grid-cols-2">
                      {groups.map((group) => (
                        <li key={group.id}>
                          <button
                            type="button"
                            data-group={group.id}
                            onClick={() => pick(group)}
                            className="group flex min-h-16 w-full items-center justify-between gap-3 rounded-2xl border border-border bg-surface px-4 text-left transition-colors hover:border-primary hover:bg-primary-soft/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                          >
                            <span className="break-words font-display text-xl font-semibold">{group.label}</span>
                            <ArrowRight aria-hidden className="size-5 shrink-0 text-muted group-hover:text-primary" />
                          </button>
                        </li>
                      ))}
                    </ul>
                    {joinError ? (
                      <Banner tone="warning" className="mt-5">
                        {joinError}
                      </Banner>
                    ) : null}
                    <p className="mt-4 flex items-start gap-2 text-xs leading-5 text-muted">
                      <LockKeyhole aria-hidden className="mt-0.5 size-3.5 shrink-0" />
                      {t("join.group.privacy")}
                    </p>
                  </section>
                ) : (
                  <>
                  <ol className="mt-6 space-y-4 text-sm leading-6">
                    <li className="flex items-center gap-3">
                      <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-positive/15 text-foreground">
                        <Check aria-hidden className="size-4" />
                      </span>
                      {t("join.ready")}
                    </li>
                    <li className="flex items-center gap-3">
                      <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary">
                        <Clock3 aria-hidden className="size-4" />
                      </span>
                      {preview.lecture.status === "scheduled"
                        ? t("join.scheduled")
                        : t("student.live")}
                    </li>
                  </ol>
                  {joinError ? (
                    <Banner tone="warning" className="mt-5">
                      {joinError}
                    </Banner>
                  ) : null}
                  <Button
                    size="lg"
                    className="mt-7 w-full"
                    onClick={() => void join()}
                    loading={joining}
                  >
                    {joining ? t("join.joining") : t("join.cta")}
                  </Button>
                  </>
                )}
                {preview.lecture.status === "scheduled" ? (
                  <p className="mt-3 text-center text-xs text-muted">{t("join.waitForStart")}</p>
                ) : null}
              </>
            ) : null}

            {state === "ready" && !preview ? (
              <Banner tone="warning" className="mt-6">
                <WifiOff aria-hidden className="mr-1 inline size-4" />
                {t("errors.network")}
              </Banner>
            ) : null}
          </div>
        </div>
      </main>
    </div>
  );
}

/**
 * "Are you from this group?" with a ring that empties over five seconds. Yes joins now,
 * Cancel goes back to the list; with nothing pressed the lecture opens when the ring is empty.
 */
function ConfirmGroup({
  group,
  seconds,
  joining,
  onYes,
  onCancel,
}: {
  group: GroupRef;
  seconds: number;
  joining: boolean;
  onYes: () => void;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  const radius = 26;
  const circumference = 2 * Math.PI * radius;
  const left = Math.max(0, seconds);
  return (
    <section className="mt-6 text-center" aria-labelledby="confirm-group">
      <div className="relative mx-auto grid size-[72px] place-items-center" role="timer" aria-label={t("join.group.countdown", { seconds: left })}>
        <svg aria-hidden viewBox="0 0 64 64" className="absolute inset-0 size-full -rotate-90">
          <circle cx="32" cy="32" r={radius} fill="none" strokeWidth="5" className="stroke-primary-soft" />
          <circle
            cx="32"
            cy="32"
            r={radius}
            fill="none"
            strokeWidth="5"
            strokeLinecap="round"
            className="stroke-primary transition-[stroke-dashoffset] duration-1000 ease-linear motion-reduce:transition-none"
            strokeDasharray={circumference}
            strokeDashoffset={circumference * (1 - left / CONFIRM_SECONDS)}
          />
        </svg>
        <span aria-hidden className="font-display text-2xl font-semibold tabular-nums">{left}</span>
      </div>
      <h2 id="confirm-group" className="mt-4 text-xl font-semibold" aria-live="polite">
        {t("join.group.confirm", { group: group.label })}
      </h2>
      <p className="mx-auto mt-1.5 max-w-sm text-sm leading-6 text-muted">
        {t("join.group.confirmBody", { seconds: CONFIRM_SECONDS })}
      </p>
      <div className="mt-6 grid gap-2.5">
        <Button size="lg" onClick={onYes} loading={joining} autoFocus>
          {joining ? t("join.joining") : t("join.group.yes")}
        </Button>
        <Button size="lg" variant="ghost" onClick={onCancel} disabled={joining}>
          {t("join.group.cancel")}
        </Button>
      </div>
    </section>
  );
}

/** Re-enter the code right where the mismatch was reported, instead of starting over on the home page. */
function RetryCode({ initial, onSameCode }: { initial: string; onSameCode: () => void }) {
  const { t } = useI18n();
  const router = useRouter();
  const [value, setValue] = useState(initial);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const input = document.getElementById("retry-code");
    if (input instanceof HTMLInputElement) {
      input.focus();
      input.select();
    }
  }, []);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = normalizeJoinCode(value);
    if (!isJoinCodeComplete(next)) {
      setError(t("join.invalid.body"));
      return;
    }
    if (next === initial) onSameCode();
    else router.push(`/join/${next}`);
  }

  return (
    <form onSubmit={submit} noValidate className="mx-auto grid w-full max-w-xs gap-3 text-left">
      <Input
        id="retry-code"
        label={t("join.codeLabel")}
        value={value}
        onChange={(event) => {
          setValue(normalizeJoinCode(event.target.value));
          setError(null);
        }}
        error={error}
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        maxLength={6}
        className="font-display text-lg uppercase tracking-[0.2em] tabular-nums"
      />
      <Button type="submit">{t("common.retry")}</Button>
    </form>
  );
}
