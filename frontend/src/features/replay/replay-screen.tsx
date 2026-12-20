"use client";

import { BookOpen, CheckCircle2, History, WifiOff } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";

import { LectureHeader } from "@/components/shell/lecture-header";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { api, ApiError, type ReplayExcerpt, type ReplayMoment, type ReplayStartOut, type ReplayTurnOut } from "@/lib/api/client";
import { formatDate } from "@/lib/format-date";
import { isUncertainOutcome } from "@/lib/api/errors";
import { useOnlineStatus } from "@/lib/hooks/use-online-status";
import { usePrunedLecture } from "@/lib/hooks/use-pruned-lecture";
import { useI18n } from "@/lib/i18n";
import { hasValidReplayAccess } from "@/lib/storage/access";
import {
  getHistoryRevision, getSession, listConfirmedSignals, listReplayProgress, listStoredGapCards, saveReplayProgress,
  type LocalSession, type StoredReplayMessage, type StoredReplayProgress,
} from "@/lib/storage/db";
import { cn, formatOffset } from "@/lib/utils";

import { Citations, ReplaySource } from "./citations";
import { boundedReplayHistory } from "./replay-helpers";
import styles from "./replay.module.css";

type Discussion = {
  moment: ReplayMoment;
  source: ReplayStartOut["source"];
  ownerToken: string;
  historyRevision: number;
  messages: StoredReplayMessage[];
  stateToken: string | null;
  stage: "mcq" | "socratic" | "complete";
  completed: boolean;
  blocked: boolean;
};

function errorKey(error: unknown): string {
  if (!(error instanceof ApiError)) return "replay.generic";
  if (error.status === 0) return "replay.network";
  if (error.code === "LECTURE_NOT_ENDED") return "replay.notEnded";
  if (error.code === "TRANSCRIPT_REQUIRED") return "replay.noTranscript";
  if (error.code === "TRANSCRIPT_EVIDENCE_REQUIRED" || error.code === "INSUFFICIENT_EVIDENCE") return "replay.noEvidence";
  if (error.code === "AI_BUDGET_EXHAUSTED") return "replay.budget";
  if (error.code === "AI_UNAVAILABLE" || error.status === 503) return "replay.aiUnavailable";
  if (["REPLAY_STATE_INVALID", "REPLAY_STATE_EXPIRED", "REPLAY_STATE_REPLAYED", "REPLAY_COMPLETE", "INVALID_STAGE"].includes(error.code)) return "replay.stateExpired";
  if (error.status === 401 || error.status === 403) return "replay.expired";
  if (error.status === 404) return "replay.notFound";
  if (error.status === 429) return "replay.rateLimit";
  if (error.status === 422) return "replay.validation";
  return "replay.generic";
}

function Dialogue({ messages }: { messages: StoredReplayMessage[] }) {
  const { t } = useI18n();
  return <ol className={styles.messages}>
    {messages.map((message, index) => <li key={index} className={cn(styles.message, message.role === "student" && styles.messageStudent)}>
      <div className="flex flex-wrap items-center gap-2"><span className="text-sm font-semibold">{t(message.role === "student" ? "replay.you" : "replay.axiom")}</span>{message.source ? <ReplaySource source={message.source} /> : null}</div>
      <p className={styles.messageText}>{message.text}</p>
      {message.options?.length ? <ul className="mt-3 list-inside list-disc space-y-1 text-sm text-muted">{message.options.map((option) => <li key={option.id}>{option.text}</li>)}</ul> : null}
      <Citations citations={message.citations ?? []} />
    </li>)}
  </ol>;
}

export function ReplayScreen({ lectureId }: { lectureId: string }) {
  usePrunedLecture(lectureId);
  return <ReplayContent key={lectureId} lectureId={lectureId} />;
}

function ReplayContent({ lectureId }: { lectureId: string }) {
  const { t, locale } = useI18n();
  const [cardCount, setCardCount] = useState<number | undefined>(undefined);
  // What was said around each marked moment: read-only context for choosing, never sent back.
  const [excerpts, setExcerpts] = useState<Record<number, ReplayExcerpt> | null>(null);
  const [checkedAt, setCheckedAt] = useState(() => Date.now());
  const [session, setSession] = useState<LocalSession | null>(null);
  const [offsets, setOffsets] = useState<number[]>([]);
  const [selected, setSelected] = useState<number[]>([]);
  const [saved, setSaved] = useState<StoredReplayProgress[]>([]);
  const [moments, setMoments] = useState<ReplayStartOut | null>(null);
  const [active, setActive] = useState<Discussion | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<"moments" | "turn" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [accessError, setAccessError] = useState<string | null>(null);
  const [storageError, setStorageError] = useState(false);
  const offline = !useOnlineStatus();
  const [answer, setAnswer] = useState("");
  const [choice, setChoice] = useState("");
  const mounted = useRef(false);
  const busyRef = useRef(false);
  const requestRef = useRef<AbortController | null>(null);
  const localVersion = useRef(0);
  const historyRevision = useRef<number | null>(null);
  const responseHeading = useRef<HTMLHeadingElement>(null);
  const discussions = useRef<Record<number, Discussion>>({});

  function remember(discussion: Discussion) {
    discussions.current[discussion.moment.offset_ms] = discussion;
    setActive(discussion);
  }

  const clearStaleHistory = useCallback((reason = "replay.historyChanged") => {
    historyRevision.current = null;
    ++localVersion.current;
    requestRef.current?.abort();
    busyRef.current = false;
    discussions.current = {};
    setBusy(null); setLoading(false); setActive(null); setMoments(null);
    setSaved([]); setOffsets([]); setSelected([]); setAnswer(""); setChoice("");
    setError(null); setStorageError(false); setAccessError(reason);
  }, []);

  const sameHistory = useCallback(async (expected: number | null): Promise<boolean> => {
    const current = await getHistoryRevision(lectureId);
    if (!mounted.current || expected === null || historyRevision.current !== expected) return false;
    if (current < 0) { clearStaleHistory("replay.storageUnavailable"); return false; }
    if (current !== expected) {
      clearStaleHistory();
      return false;
    }
    return true;
  }, [clearStaleHistory, lectureId]);

  const loadLocal = useCallback(async () => {
    const version = ++localVersion.current;
    requestRef.current?.abort();
    busyRef.current = false;
    setBusy(null);
    setLoading(true);
    historyRevision.current = null;
    setActive(null);
    discussions.current = {};
    setMoments(null);
    setSaved([]); setOffsets([]); setSelected([]); setStorageError(false);
    setError(null);
    // Read the revision before the data, so a concurrent clear cannot pair old
    // signals with a new revision and authorize a later stale write.
    const revision = await getHistoryRevision(lectureId);
    const [nextSession, signals, progress, cards] = await Promise.all([getSession(lectureId), listConfirmedSignals(lectureId), listReplayProgress(lectureId), listStoredGapCards(lectureId)]);
    const latestRevision = await getHistoryRevision(lectureId);
    if (!mounted.current || version !== localVersion.current) return;
    setCardCount(cards.length);
    setCheckedAt(Date.now());
    if (revision < 0 || latestRevision < 0) { clearStaleHistory("replay.storageUnavailable"); return; }
    if (revision !== latestRevision) { clearStaleHistory(); return; }
    historyRevision.current = revision;
    const confirmed = [...new Set(signals.map((signal) => signal.offsetMs).filter((offset) => Number.isSafeInteger(offset) && offset >= 0))].sort((a, b) => a - b);
    setSession(nextSession);
    setAccessError(nextSession && !hasValidReplayAccess(nextSession) ? "replay.expired" : null);
    setOffsets(confirmed);
    setSelected(confirmed.slice(0, 20));
    setSaved(progress);
    setLoading(false);
    setExcerpts(null);
    if (!confirmed.length || !hasValidReplayAccess(nextSession) || (typeof navigator !== "undefined" && navigator.onLine === false)) { setExcerpts({}); return; }
    try {
      const result = await api.replayExcerpts(nextSession.replayToken, { lecture_id: lectureId, offsets_ms: confirmed.slice(0, 50) });
      if (!mounted.current || version !== localVersion.current) return;
      setExcerpts(result.lecture_id === lectureId ? Object.fromEntries(result.excerpts.map((item) => [item.offset_ms, item])) : {});
    } catch {
      // Without excerpts the list still works: each moment shows its time and a short note.
      if (mounted.current && version === localVersion.current) setExcerpts({});
    }
  }, [clearStaleHistory, lectureId]);

  useEffect(() => {
    mounted.current = true;
    void loadLocal();
    return () => { mounted.current = false; requestRef.current?.abort(); };
  }, [loadLocal]);

  useEffect(() => {
    const check = () => { if (historyRevision.current !== null) void sameHistory(historyRevision.current); };
    const visible = () => { if (document.visibilityState === "visible") check(); };
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", visible);
    return () => { window.removeEventListener("focus", check); document.removeEventListener("visibilitychange", visible); };
  }, [sameHistory]);

  async function stillOwns(token: string, request: AbortController, revision: number): Promise<boolean> {
    const current = await getSession(lectureId);
    if (!mounted.current || request.signal.aborted || requestRef.current !== request) return false;
    if (!await sameHistory(revision)) return false;
    if (request.signal.aborted || requestRef.current !== request) return false;
    if (current?.replayToken === token) return true;
    setSession(current);
    setAccessError("replay.sessionChanged");
    setActive(null);
    discussions.current = {};
    setMoments(null);
    return false;
  }

  async function run(kind: "moments" | "turn", operation: (token: string, request: AbortController, revision: number) => Promise<void>) {
    if (busyRef.current || offline || accessError) return;
    const revision = historyRevision.current;
    if (revision === null) return;
    busyRef.current = true;
    setBusy(kind);
    setError(null);
    const request = new AbortController();
    requestRef.current?.abort();
    requestRef.current = request;
    let token: string | null = null;
    try {
      if (!await sameHistory(revision)) return;
      const current = await getSession(lectureId);
      if (!mounted.current || request.signal.aborted) return;
      if (!hasValidReplayAccess(current)) throw new ApiError(401, "UNAUTHORIZED", "Replay access expired.");
      token = current.replayToken;
      setSession(current);
      if (kind === "turn" && active?.ownerToken !== token) {
        setSession(current); setAccessError("replay.sessionChanged"); setActive(null); discussions.current = {}; setMoments(null); return;
      }
      await operation(token, request, revision);
    } catch (caught) {
      if (!mounted.current || request.signal.aborted || requestRef.current !== request) return;
      if (token && !await stillOwns(token, request, revision)) return;
      if (caught instanceof ApiError && (caught.status === 401 || caught.status === 403)) setAccessError("replay.expired");
      const uncertain = isUncertainOutcome(caught);
      setError(kind === "turn" && uncertain ? "replay.uncertain" : errorKey(caught));
      if (kind === "turn") {
        // A nonce can be consumed before a timeout, budget error or lost reply.
        // No failed turn is ever replayed with the previous state token.
        setActive((current) => {
          if (!current) return null;
          const blocked = { ...current, stateToken: null, blocked: true };
          discussions.current[current.moment.offset_ms] = blocked;
          return blocked;
        });
      }
    } finally {
      if (mounted.current && requestRef.current === request) {
        busyRef.current = false;
        setBusy(null);
      }
    }
  }

  async function findMoments(requested: number[], openOffset?: number) {
    if (!requested.length) return;
    await run("moments", async (token, request, revision) => {
      const result = await api.startReplay(token, { lecture_id: lectureId, flagged_offsets_ms: requested.slice(0, 20) }, request.signal);
      if (!await stillOwns(token, request, revision)) return;
      if (result.lecture_id !== lectureId || !Array.isArray(result.moments) || !result.moments.length) throw new ApiError(409, "TRANSCRIPT_EVIDENCE_REQUIRED", "No moments returned.");
      setMoments(result);
      setActive(null);
      discussions.current = {};
      setAnswer(""); setChoice("");
      if (openOffset !== undefined) {
        const next = result.moments.find((moment) => moment.offset_ms === openOffset) ?? result.moments[0];
        if (next) remember({ moment: next, source: result.source, ownerToken: token, historyRevision: revision, messages: [], stateToken: null, stage: "mcq", completed: false, blocked: false });
      }
    });
  }

  async function openMoment(moment: ReplayMoment) {
    const revision = historyRevision.current;
    if (busyRef.current || !session || !moments || revision === null || !await sameHistory(revision)) return;
    remember(discussions.current[moment.offset_ms] ?? { moment, source: moments.source, ownerToken: session.replayToken, historyRevision: revision, messages: [], stateToken: null, stage: "mcq", completed: false, blocked: false });
    setError(null); setAnswer(""); setChoice("");
  }

  async function persist(discussion: Discussion, outcome?: StoredReplayProgress["outcome"]) {
    if (!await sameHistory(discussion.historyRevision)) return false;
    // Construct the persisted object explicitly: signed moment/state and access
    // tokens must never enter dialogue storage or a URL.
    const record: StoredReplayProgress = {
      id: `${lectureId}:${discussion.moment.offset_ms}`, lectureId, offsetMs: discussion.moment.offset_ms,
      conceptTitle: discussion.moment.concept_title, recap: discussion.moment.recap.text,
      recapCitations: discussion.moment.recap.citations ?? [], source: discussion.source,
      messages: discussion.messages, completed: discussion.completed,
      outcome: outcome ?? saved.find((item) => item.offsetMs === discussion.moment.offset_ms)?.outcome ?? "unclear",
      updatedAt: new Date().toISOString(),
    };
    const stored = await saveReplayProgress(record, discussion.historyRevision);
    if (!await sameHistory(discussion.historyRevision)) return false;
    if (!stored) setStorageError(true);
    else setSaved((current) => [...current.filter((item) => item.id !== record.id), record].sort((a, b) => a.offsetMs - b.offsetMs));
    return true;
  }

  async function send(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (!active || active.blocked || active.completed) return;
    const previous = active;
    const latest = previous.messages.at(-1);
    const first = previous.messages.length === 0;
    const selectedOption = latest?.kind === "mcq" ? latest.options?.find((option) => option.id === choice) : undefined;
    if (!first && (latest?.kind === "mcq" ? !selectedOption : !answer.trim() || answer.trim().length > 600)) return;
    const text = selectedOption?.text ?? answer.trim();
    // The stateless server does not retain MCQ options: send the meaning as
    // well as the ID so retrieval and the next question see the chosen answer.
    const input: Record<string, string> | null = first ? null : selectedOption ? { choice_id: selectedOption.id, text: selectedOption.text.trim().slice(0, 600) } : { text };
    await run("turn", async (token, request, revision) => {
      const result: ReplayTurnOut = await api.replayTurn(token, {
        lecture_id: lectureId, moment_id: previous.moment.moment_id,
        stage: first ? "mcq" : "socratic", state_token: previous.stateToken,
        history: boundedReplayHistory(previous.messages), input,
      }, request.signal);
      if (!await stillOwns(token, request, revision)) return;
      if (!result.turn || typeof result.turn.text !== "string" || !result.turn.text.trim() || !result.state_token ||
        !["mcq", "question", "reflection", "refusal"].includes(result.turn.kind) ||
        !["mcq", "socratic", "complete"].includes(result.stage) ||
        typeof result.turn.source !== "string" || !["live", "prebaked", "template"].includes(result.turn.source) ||
        (result.turn.kind === "mcq" && (!result.turn.options || result.turn.options.length < 2 || result.turn.options.some((option) => !option.id || option.id.length > 400 || !option.text?.trim())))) {
        throw new ApiError(502, "INVALID_RESPONSE", "Invalid replay response.");
      }
      const response: StoredReplayMessage = {
        role: "axiom", text: result.turn.text, kind: result.turn.kind,
        citations: result.turn.citations ?? [], source: result.turn.source,
        options: (result.turn.options ?? []).map((option) => ({ id: option.id ?? "", text: option.text ?? "" })),
      };
      const completed = result.stage === "complete" || result.turn.stage_complete === true || result.turn.kind === "refusal";
      const next: Discussion = {
        ...previous, messages: [...previous.messages, ...(!first ? [{ role: "student" as const, text }] : []), response],
        stateToken: completed ? null : result.state_token, stage: result.stage, completed, blocked: false,
      };
      if (!await persist(next) || !await stillOwns(token, request, revision)) return;
      remember(next); setAnswer(""); setChoice("");
      if (mounted.current) responseHeading.current?.focus();
    });
  }

  const disabled = Boolean(busy) || offline || Boolean(accessError) || !session;
  const currentRecord = active ? saved.find((item) => item.offsetMs === active.moment.offset_ms) : undefined;
  const latest = active?.messages.at(-1);
  const rejoin = session?.joinCode ? `/join/${session.joinCode}` : "/#join";

  return <div className="app-page">
    <SiteHeader current="materials" />
    <main id="main" className="container-page py-8 sm:py-10">
      <LectureHeader
        lectureId={lectureId}
        session={session}
        current="review"
        moments={loading ? undefined : offsets.length}
        cards={loading ? undefined : cardCount}
        now={checkedAt}
        fallbackTitle={t("replay.title")}
      />
      {offline ? <p role="status" className="app-panel app-panel-rose mt-4 flex gap-3 p-5 text-sm leading-6"><WifiOff aria-hidden className="size-5 shrink-0" />{t("replay.offline")}</p> : null}
      {storageError ? <p role="alert" className="app-panel app-panel-rose mt-4 p-5 text-sm leading-6">{t("replay.storageError")}</p> : null}
      {loading ? <div role="status" aria-label={t("replay.loading")} className="app-panel mt-8 space-y-5 p-6 sm:p-8"><Skeleton className="h-20" /><Skeleton className="h-60" /><span className="sr-only">{t("replay.loading")}</span></div> : <>
        {!session ? <div className="mt-8"><EmptyState title={t("replay.noSession")} body={t("replay.noSessionBody")} action={<Link href={rejoin} className="inline-flex min-h-11 items-center rounded-xl bg-primary px-5 font-semibold text-primary-foreground">{t("replay.rejoin")}</Link>} /></div> : null}
        {accessError ? <div role="alert" className="app-panel app-panel-rose mt-6 p-5 sm:p-6"><p className="leading-7">{t(accessError)}</p><div className="mt-4 flex flex-wrap gap-3"><Button variant="secondary" onClick={() => void loadLocal()}>{t("replay.reload")}</Button><Link href={rejoin} className="inline-flex min-h-11 items-center rounded-xl px-3 font-semibold text-primary">{t("replay.rejoin")}</Link></div></div> : null}
        {session && offsets.length === 0 ? <div className="mt-8"><EmptyState icon={<History aria-hidden className="size-6" />} title={t("replay.noSignals")} body={t("replay.noSignalsBody")} /></div> : null}
        {offsets.length ? <div className="mt-6 flex flex-wrap items-start gap-6">
          <section className="min-w-0 flex-[999_1_560px] overflow-hidden rounded-[18px] border border-border bg-surface" aria-labelledby="choose-moments">
            <div className="flex flex-wrap items-center gap-3 border-b border-border/70 px-5 py-5 sm:px-6">
              <div className="min-w-0 flex-1">
                <h2 id="choose-moments" className="font-display text-xl font-semibold">{t("study.review.heading")}</h2>
                <p className="mt-1 text-sm text-muted">{t("study.review.hint")}</p>
              </div>
              <Button
                variant="secondary"
                size="sm"
                disabled={disabled}
                onClick={() => setSelected(selected.length === Math.min(offsets.length, 20) ? [] : offsets.slice(0, 20))}
              >{t(selected.length === Math.min(offsets.length, 20) ? "study.review.clearAll" : "study.review.selectAll")}</Button>
            </div>
            {excerpts === null ? <p role="status" className="sr-only">{t("study.review.loadingExcerpts")}</p> : null}
            <ul>
              {offsets.map((offset) => {
                const on = selected.includes(offset);
                const excerpt = excerpts?.[offset];
                return <li key={offset} className="border-b border-border/70 last:border-b-0">
                  <label id={`offset-${offset}`} className={cn("flex cursor-pointer items-start gap-4 px-5 py-5 sm:px-6", on ? "bg-surface" : "bg-surface-raised")}>
                    <input
                      type="checkbox"
                      checked={on}
                      aria-label={t("replay.mark", { time: formatOffset(offset) })}
                      disabled={disabled || (!on && selected.length >= 20)}
                      className="mt-1 size-5 shrink-0 accent-primary"
                      onChange={(event) => setSelected((current) => event.target.checked ? [...current, offset].sort((a, b) => a - b) : current.filter((item) => item !== offset))}
                    />
                    <span className="w-16 shrink-0"><span className="app-moment-pill tabular-nums">{formatOffset(offset)}</span></span>
                    <span className={cn("flex min-w-0 flex-1 flex-col gap-1.5", !on && "text-muted")}>
                      {excerpt ? <>
                        <span className="break-words text-base leading-relaxed">
                          {excerpt.before ? <>{excerpt.before} </> : null}
                          <mark className="rounded bg-moment-soft px-0.5 text-foreground">{excerpt.focus}</mark>
                          {excerpt.after ? <> {excerpt.after}</> : null}
                        </span>
                        <span className="text-[13px] tabular-nums text-muted">{t("study.review.excerpt", { start: formatOffset(excerpt.start_ms), end: formatOffset(excerpt.end_ms) })}</span>
                      </> : excerpts === null ? <>
                        <Skeleton className="h-5 w-11/12" /><Skeleton className="h-4 w-2/5" />
                      </> : <span className="text-sm leading-6 text-muted">{t("study.review.noExcerpt")}</span>}
                    </span>
                  </label>
                </li>;
              })}
            </ul>
          </section>
          <aside className="flex flex-[1_1_300px] flex-col gap-4 rounded-[18px] border border-border bg-surface p-6 lg:sticky lg:top-6">
            <div>
              <p className="text-sm text-muted">{t("study.review.selected")}</p>
              <p className="mt-0.5 font-display text-[32px] font-semibold tabular-nums" aria-live="polite">{selected.length} <span className="text-base font-medium text-muted">{t("study.review.of", { total: offsets.length })}</span></p>
            </div>
            <p className="text-[15px] leading-relaxed text-muted-strong">{t("study.review.asideBody")}</p>
            <Button size="lg" className="w-full" disabled={disabled || selected.length === 0} loading={busy === "moments"} onClick={() => void findMoments(selected)}>{t("replay.find")}</Button>
            {session && hasValidReplayAccess(session, checkedAt) ? <p className="text-[13px] text-muted">{t("study.review.until", { date: formatDate(session.replayTokenExpiresAt, locale, { time: true }) })}</p> : null}
          </aside>
        </div> : null}
        {error ? <div className="mt-6"><ErrorState title={t("replay.error")} body={t(error)} /></div> : null}
        <p role="status" aria-live="polite" className="mt-3 text-sm text-muted">{busy ? t(busy === "moments" ? "replay.finding" : "replay.thinking") : ""}</p>
        {moments ? <section className="mt-8" aria-labelledby="replay-moments"><h2 id="replay-moments" className="text-2xl font-semibold">{t("replay.moments")}</h2><p className="mt-2 text-sm leading-6 text-muted">{t("replay.combined")}</p><div className="mt-5 grid gap-4 sm:grid-cols-2">
          {moments.moments.map((moment) => <button key={moment.offset_ms} type="button" disabled={disabled} onClick={() => openMoment(moment)} aria-pressed={active?.moment.offset_ms === moment.offset_ms} aria-label={t("replay.openMoment", { time: formatOffset(moment.offset_ms), concept: moment.concept_title })} className={styles.moment}><span className="text-xs font-semibold tabular-nums text-primary-strong">{formatOffset(moment.offset_ms)}</span><span className="mt-2 block break-words text-lg font-semibold leading-snug">{moment.concept_title}</span></button>)}
        </div></section> : null}
        {active ? <section className={cn("app-panel app-panel-rose mt-8", styles.discussion)} aria-labelledby="discussion-title">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <h2 id="discussion-title" className="break-words text-2xl font-semibold leading-snug sm:text-3xl">{active.moment.concept_title}</h2>
            <ReplaySource source={active.source} />
          </div>
          <p className="mt-3 text-xs font-medium leading-6 tabular-nums text-muted">{t("replay.window", { start: formatOffset(active.moment.window.start_ms), end: formatOffset(active.moment.window.end_ms) })}</p>
          <div className={styles.discussionGrid}>
            <div className={styles.recap}>
              <h3 className="text-lg font-semibold">{t("replay.recap")}</h3>
              <p className="mt-4 whitespace-pre-wrap break-words leading-8">{active.moment.recap.text}</p>
              <Citations citations={active.moment.recap.citations ?? []} />
            </div>
            <div className={styles.conversation}>
              <h3 ref={responseHeading} tabIndex={-1} className="rounded-lg text-xl font-semibold outline-offset-4">{t("replay.discussion")}</h3>
              <div className="mt-5"><Dialogue messages={active.messages} /></div>
              {active.messages.length === 0 ? <div className="mt-5">{currentRecord ? <p className="mb-4 text-sm leading-6 text-muted">{t("replay.restartHint")}</p> : null}<Button disabled={disabled || active.blocked} onClick={() => void send()} loading={busy === "turn"}>{t("replay.begin")}</Button></div> : null}
              {active.messages.length > 0 && !active.completed && !active.blocked ? <form onSubmit={send} className="mt-6 space-y-5">
                {latest?.kind === "mcq" ? <fieldset disabled={disabled} className="space-y-3">
                  <legend className="mb-3 text-sm font-semibold">{t("replay.choose")}</legend>
                  {latest.options?.map((option) => <label key={option.id} className={styles.choice}>
                    <input type="radio" name="replay-choice" value={option.id} checked={choice === option.id} onChange={() => setChoice(option.id)} className="size-4 shrink-0 accent-primary" />
                    <span className="break-words">{option.text}</span>
                  </label>)}
                </fieldset> : <div>
                  <label htmlFor="replay-answer" className="mb-3 block text-sm font-semibold">{t("replay.answer")}</label>
                  <textarea id="replay-answer" rows={4} maxLength={600} value={answer} disabled={disabled} onChange={(event) => setAnswer(event.target.value)} aria-describedby="replay-answer-hint" className="w-full rounded-2xl border border-border bg-surface p-4 text-base leading-7" />
                  <p id="replay-answer-hint" className="mt-2 text-xs leading-6 text-muted">{t("replay.answerHint")}</p>
                </div>}
                <Button type="submit" disabled={disabled || (latest?.kind === "mcq" ? !choice : !answer.trim())} loading={busy === "turn"}>{t("replay.send")}</Button>
              </form> : null}
              {active.completed ? <div className="mt-6 border-t border-border pt-5">
                <h3 className="flex items-center gap-2 text-xl font-semibold"><CheckCircle2 aria-hidden className="size-5 shrink-0 text-good" />{t("replay.complete")}</h3>
                <p className="mt-2 text-sm leading-7">{t(latest?.kind === "refusal" ? "replay.refusal" : "replay.completeBody")}</p>
              </div> : null}
              {active.blocked || active.completed ? <div className="mt-5"><p className="text-sm leading-6 text-muted">{t("replay.restartHint")}</p><Button className="mt-4" variant="secondary" disabled={disabled} onClick={() => void findMoments([active.moment.offset_ms], active.moment.offset_ms)}>{t("replay.restart")}</Button></div> : null}
              {active.messages.length > 0 ? <fieldset className="mt-7 border-t border-border pt-5" disabled={Boolean(busy)}>
                <legend className="pr-3 text-sm font-semibold">{t("replay.outcome")}</legend>
                <div className="flex flex-wrap gap-2">{(["unclear", "partial", "clear"] as const).map((value) => <button key={value} type="button" aria-pressed={(currentRecord?.outcome ?? "unclear") === value} onClick={() => void persist(active, value)} className={cn("min-h-11 rounded-2xl border px-4 py-2 text-sm font-medium", (currentRecord?.outcome ?? "unclear") === value ? "border-primary/60 bg-primary-soft text-primary-strong" : "border-border bg-surface hover:bg-primary-soft/50")}>{t(`replay.outcome.${value}`)}</button>)}</div>
              </fieldset> : null}
            </div>
          </div>
        </section> : null}
        {saved.length ? <section className="mt-10" aria-labelledby="saved-replay"><h2 id="saved-replay" className="text-2xl font-semibold">{t("replay.saved")}</h2><p className="mt-3 text-sm leading-6 text-muted">{t("replay.savedHint")}</p><div className="mt-5 space-y-4">{saved.map((record) => <details key={record.id} className="app-panel p-5 sm:p-6"><summary className="cursor-pointer break-words font-semibold leading-7">{formatOffset(record.offsetMs)} · {record.conceptTitle}<span className="ml-2 text-xs font-normal text-muted">{t(record.completed ? "replay.complete" : "replay.inProgress")} · {t(`replay.outcome.${record.outcome}`)}</span></summary><div className="mt-5"><ReplaySource source={record.source} /><p className="mt-4 whitespace-pre-wrap break-words leading-7">{record.recap}</p><Citations citations={record.recapCitations} /><div className="mt-6"><Dialogue messages={record.messages} /></div><p className="mt-5 text-sm text-muted">{t("replay.restartHint")}</p><Button className="mt-4" variant="secondary" disabled={disabled} onClick={() => void findMoments([record.offsetMs], record.offsetMs)}>{t("replay.restart")}</Button></div></details>)}</div></section> : null}
        {saved.length || active?.completed ? <Link href={`/materials/${lectureId}/cards`} className="mt-8 inline-flex min-h-12 items-center gap-2 rounded-xl bg-gradient-to-br from-primary to-primary-strong px-5 py-3 text-sm font-medium text-primary-foreground shadow-soft hover:brightness-110"><BookOpen aria-hidden className="size-4" />{t("replay.gapcards")}</Link> : null}
      </>}
    </main>
    <SiteFooter />
  </div>;
}
