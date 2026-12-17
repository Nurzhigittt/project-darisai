"use client";

import { ArrowLeft, BookOpen, Plus, RefreshCw, WifiOff } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { StudentLectureTabs } from "@/components/shell/student-lecture-tabs";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { api, ApiError } from "@/lib/api/client";
import { useOnlineStatus } from "@/lib/hooks/use-online-status";
import { useI18n } from "@/lib/i18n";
import { hasValidReplayAccess } from "@/lib/storage/access";
import { getHistoryRevision, getSession, listConfirmedSignals, listReplayProgress, listStoredGapCards, reviewStoredGapCard, saveStoredGapCards, type LocalSession, type StoredGapCard } from "@/lib/storage/db";

import { GapCardList } from "./card-list";

function failureKey(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === "LECTURE_NOT_ENDED") return "gapcards.notEnded";
    if (["TRANSCRIPT_REQUIRED", "TRANSCRIPT_EVIDENCE_REQUIRED"].includes(error.code)) return "gapcards.noTranscript";
    if (["REPLAY_STATE_INVALID", "REPLAY_STATE_EXPIRED"].includes(error.code)) return "gapcards.momentExpired";
    if (error.code === "AI_BUDGET_EXHAUSTED") return "gapcards.budget";
    if (error.code === "AI_UNAVAILABLE" || error.status === 503) return "gapcards.aiUnavailable";
    if (error.status === 401 || error.status === 403) return "gapcards.expired";
    if (error.status === 429) return "gapcards.rateLimit";
    if (error.status === 404) return "gapcards.unavailable";
    if (error.status === 422) return "gapcards.invalid";
    if (error.status === 0) return "gapcards.network";
  }
  return "gapcards.error";
}

export function GapCardsScreen({ lectureId }: { lectureId: string }) {
  return <GapCardsContent key={lectureId} lectureId={lectureId} />;
}

function GapCardsContent({ lectureId }: { lectureId: string }) {
  const { t } = useI18n();
  const [session, setSession] = useState<LocalSession | null>(null);
  const [cards, setCards] = useState<StoredGapCard[]>([]);
  const [signalCount, setSignalCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [generating, setGenerating] = useState(false);
  const offline = !useOnlineStatus();
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [durable, setDurable] = useState(true);
  const [checkedAt, setCheckedAt] = useState(0);
  const active = useRef(false);
  const busyRef = useRef(false);
  const historyRevision = useRef<number | null>(null);
  const controller = useRef<AbortController | null>(null);

  const invalidateHistory = useCallback((key: string) => {
    historyRevision.current = null;
    controller.current?.abort(); busyRef.current = false; setBusy(false); setGenerating(false);
    setCards([]); setSignalCount(0); setMessage(null);
    setError(key);
  }, []);

  useEffect(() => {
    active.current = true;
    void (async () => {
      // Read the revision before the data snapshot so a concurrent clear cannot
      // pair old data with the new revision.
      const revision = await getHistoryRevision(lectureId);
      const [nextSession, stored, signals] = await Promise.all([getSession(lectureId), listStoredGapCards(lectureId), listConfirmedSignals(lectureId)]);
      const currentRevision = await getHistoryRevision(lectureId);
      if (!active.current) return;
      setSession(nextSession);
      setCheckedAt(Date.now());
      if (revision < 0 || currentRevision < 0) setError("gapcards.storageError");
      else if (revision !== currentRevision) setError("gapcards.historyChanged");
      else {
        historyRevision.current = revision;
        setCards(stored);
        setSignalCount(signals.length);
      }
      setLoading(false);
    })();
    return () => { active.current = false; controller.current?.abort(); };
  }, [lectureId]);

  useEffect(() => {
    const verify = () => {
      const expected = historyRevision.current;
      if (expected === null) return;
      void getHistoryRevision(lectureId).then((revision) => {
        if (!active.current || historyRevision.current !== expected || revision === expected) return;
        invalidateHistory(revision < 0 ? "gapcards.storageError" : "gapcards.historyChanged");
      });
    };
    const visibility = () => { if (document.visibilityState === "visible") verify(); };
    window.addEventListener("focus", verify);
    document.addEventListener("visibilitychange", visibility);
    return () => { window.removeEventListener("focus", verify); document.removeEventListener("visibilitychange", visibility); };
  }, [lectureId, invalidateHistory]);

  useEffect(() => {
    if (!session) return;
    const remaining = new Date(session.replayTokenExpiresAt).getTime() - Date.now();
    if (!Number.isFinite(remaining) || remaining <= 0) return;
    const timer = window.setTimeout(() => setCheckedAt(Date.now()), Math.min(remaining + 1, 2_147_483_647));
    return () => window.clearTimeout(timer);
  }, [session]);

  async function historyUnchanged(expected: number, request?: AbortController): Promise<boolean> {
    const revision = await getHistoryRevision(lectureId);
    if (!active.current || request?.signal.aborted || historyRevision.current !== expected) return false;
    if (revision >= 0 && revision === expected) return true;
    invalidateHistory(revision < 0 ? "gapcards.storageError" : "gapcards.historyChanged");
    return false;
  }

  async function generate() {
    const expectedRevision = historyRevision.current;
    if (busyRef.current || offline || expectedRevision === null) return;
    busyRef.current = true;
    setBusy(true);
    setGenerating(true);
    setError(null);
    setMessage(null);
    const request = new AbortController();
    controller.current = request;
    try {
      if (!await historyUnchanged(expectedRevision, request)) return;
      const [currentSession, signals, progress] = await Promise.all([getSession(lectureId), listConfirmedSignals(lectureId), listReplayProgress(lectureId)]);
      if (!await historyUnchanged(expectedRevision, request)) return;
      setSession(currentSession);
      setCheckedAt(Date.now());
      setSignalCount(signals.length);
      if (!hasValidReplayAccess(currentSession)) { setError("gapcards.expired"); return; }
      const offsets = [...new Set(signals.map((signal) => signal.offsetMs))].filter((offset) => Number.isInteger(offset) && offset >= 0).sort((a, b) => b - a).slice(0, 20);
      if (offsets.length === 0) { setError("gapcards.noSignals"); return; }
      // Signed moment IDs are fetched afresh and remain in memory only.
      const replay = await api.startReplay(currentSession.replayToken, { lecture_id: lectureId, flagged_offsets_ms: offsets }, request.signal);
      if (!await historyUnchanged(expectedRevision, request)) return;
      if (replay.lecture_id !== lectureId || !replay.moments.length) { setError("gapcards.noTranscript"); return; }
      const moments = replay.moments.slice(0, 20);
      const result = await api.generateGapCards(currentSession.replayToken, {
        lecture_id: lectureId,
        moments: moments.map((moment) => ({ moment_id: moment.moment_id, outcome: progress.find((item) => item.offsetMs === moment.offset_ms)?.outcome ?? "unclear" })),
      }, request.signal);
      if (!await historyUnchanged(expectedRevision, request)) return;
      if ((await getSession(lectureId))?.replayToken !== currentSession.replayToken) { setError("gapcards.expired"); return; }
      if (!active.current || request.signal.aborted) return;
      if (result.lecture_id !== lectureId || result.cards.some((card) => !moments.some((moment) => moment.moment_id === card.moment_id) || !card.validation.schema_ok || !card.validation.citations_ok || card.validation.answer_leak)) {
        setError("gapcards.invalidResponse"); return;
      }
      if (!result.cards.length) { setError("gapcards.noCards"); return; }
      const createdAt = new Date().toISOString();
      const next = result.cards.map((card): StoredGapCard => {
        const offsetMs = moments.find((moment) => moment.moment_id === card.moment_id)!.offset_ms;
        return {
          id: `${lectureId}:${card.card_id}`, lectureId, offsetMs, front: card.front, quote: card.back.quote,
          createdAt, conceptTitle: card.concept_title, source: card.source, citation: card.back.citation, difficulty: card.difficulty,
        };
      });
      const saved = await saveStoredGapCards(lectureId, next, expectedRevision);
      // Read back the transactional merge, including ratings written in another tab.
      const persisted = saved ? await listStoredGapCards(lectureId) : next;
      if (!await historyUnchanged(expectedRevision, request)) return;
      setCards(persisted); setDurable(saved);
      setMessage(saved ? "gapcards.generated" : null);
      if (!saved) setError("gapcards.storageError");
    } catch (caught) {
      if (active.current && !request.signal.aborted && await historyUnchanged(expectedRevision, request)) setError(failureKey(caught));
    } finally {
      if (active.current && !request.signal.aborted) { busyRef.current = false; setBusy(false); setGenerating(false); }
    }
  }

  /** Got it or Review again on one card, guarded like every other write against a cleared history. */
  async function rate(card: StoredGapCard, rating: "good" | "again"): Promise<StoredGapCard | null> {
    const expectedRevision = historyRevision.current;
    if (!durable || busyRef.current || expectedRevision === null) return null;
    busyRef.current = true; setBusy(true); setError(null); setMessage(null);
    try {
      if (!await historyUnchanged(expectedRevision)) return null;
      const updated = await reviewStoredGapCard(card.id, rating, Date.now(), expectedRevision);
      if (!await historyUnchanged(expectedRevision)) return null;
      if (!updated) { setError("gapcards.storageError"); return null; }
      setCards((current) => current.map((item) => item.id === updated.id ? updated : item));
      setMessage("gapcards.reviewSaved");
      return updated;
    } finally {
      if (active.current) { busyRef.current = false; setBusy(false); }
    }
  }

  const validPass = hasValidReplayAccess(session, checkedAt);
  const canGenerate = validPass && signalCount > 0;
  // One reason only: when nothing can be created, the empty state says why instead of a second, different line.
  const blockedReason = canGenerate ? null : !validPass ? "gapcards.expired" : "gapcards.noSignals";

  return <div className="app-page">
    <SiteHeader current="materials" />
    <main id="main" className="container-page max-w-4xl py-8 sm:py-10">
      {/* One way back; the lecture's other page is a tab, not a second back link. */}
      <Link href="/materials" className="inline-flex min-h-11 items-center gap-2 rounded-lg text-sm font-semibold text-muted hover:text-foreground"><ArrowLeft aria-hidden className="size-4" />{t("materials.back")}</Link>
      {/* The lecture is the page's subject; the active tab below names what this page does for it. */}
      <h1 className="mt-3 break-words font-display text-2xl font-semibold tracking-tight sm:text-[1.75rem]">{session?.lecture.title ?? t("gapcards.title")}</h1>
      <StudentLectureTabs lectureId={lectureId} current="cards" className="mt-4" />
      {offline ? <p role="status" className="app-panel app-panel-rose mt-4 flex items-center gap-3 p-5 text-sm leading-6"><WifiOff aria-hidden className="size-5 shrink-0" />{t("gapcards.offline")}</p> : null}
      {error ? <p role="alert" className="app-panel app-panel-rose mt-4 p-5 text-sm leading-6">{t(error)}</p> : null}
      {loading ? <div role="status" aria-label={t("gapcards.loading")} className="mt-6 space-y-3"><Skeleton className="h-12 w-full" /><Skeleton className="h-16 w-full" /><Skeleton className="h-16 w-full" /><span className="sr-only">{t("gapcards.loading")}</span></div> : <>
        <div className="mt-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <p className="max-w-xl text-sm text-muted">{blockedReason ? (cards.length ? t(blockedReason) : null) : t("gapcards.generationHint")}</p>
          <Button variant={cards.length ? "secondary" : "primary"} size="sm" disabled={busy || offline || !canGenerate} loading={busy && generating} onClick={() => void generate()}>{/* Plus creates the first set; the refresh arrows only redo an existing one. */}{cards.length ? <RefreshCw aria-hidden className="size-4" /> : <Plus aria-hidden className="size-4" />}{t(cards.length ? "gapcards.refresh" : "gapcards.generate")}</Button>
        </div>
        <p role="status" aria-live="polite" className="mt-2 min-h-5 text-sm font-medium">{message ? t(message) : ""}</p>
        {cards.length === 0 ? <div className="mt-4"><EmptyState icon={<BookOpen aria-hidden className="size-6" />} title={t("gapcards.emptyTitle")} body={t(blockedReason ?? "gapcards.emptyBody")} /></div> : (
          <div className="mt-4">
            <GapCardList
              cards={cards}
              lectures={[{ id: lectureId, title: session?.lecture.title ?? "", reviewOpen: validPass }]}
              lectureId={lectureId}
              disabled={busy || !durable}
              onRate={rate}
            />
          </div>
        )}
      </>}
    </main>
    <SiteFooter />
  </div>;
}
