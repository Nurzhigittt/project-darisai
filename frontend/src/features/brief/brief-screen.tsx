"use client";

import { BookOpen, FilePlus2, FileText, Plus, RefreshCw, WifiOff } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";

import { AppHeader } from "@/components/app-header";
import { LectureTabs } from "@/components/shell/lecture-tabs";
import { PageHeader } from "@/components/shell/page-header";
import { Button, buttonClasses } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { api, ApiError, type HandoffLink, type Insight, type InsightContent, type InsightDecision, type Lecture } from "@/lib/api/client";
import { isUncertainOutcome } from "@/lib/api/errors";
import { useOnlineStatus } from "@/lib/hooks/use-online-status";
import { useProtectedProfessorSession } from "@/lib/hooks/use-professor-session";
import { useRequestLifecycle } from "@/lib/hooks/use-request-lifecycle";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { formatDate } from "@/lib/format-date";

import { InsightCard } from "./insight-card";
import { InsightContentView } from "./insight-content";
import { InsightEditor, Textarea } from "./insight-editor";

type Editor = { kind: Insight["kind"]; insight?: Insight };

function errorKey(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === "LECTURE_NOT_ENDED") return "brief.notEnded";
    if (error.code === "INSUFFICIENT_EVIDENCE") return "brief.insufficientEvidence";
    if (error.code === "AI_BUDGET_EXHAUSTED") return "brief.generationLimit";
    if (error.code === "AI_UNAVAILABLE" || error.status === 503) return "brief.aiUnavailable";
    if (error.status === 0) return "brief.network";
    if (error.status === 429) return "brief.rateLimit";
    if (error.status === 409) return "brief.conflict";
    if (error.status === 404 || error.status === 403 || error.status === 422) return "brief.notFound";
  }
  return "brief.error";
}

// A different lecture must not inherit pending requests, drafts or capabilities.
export function BriefScreen({ lectureId }: { lectureId: string }) {
  return <BriefContent key={lectureId} lectureId={lectureId} />;
}

function BriefContent({ lectureId }: { lectureId: string }) {
  const { t, locale } = useI18n();
  const [lecture, setLecture] = useState<Lecture | null>(null);
  const [insights, setInsights] = useState<Insight[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [kind, setKind] = useState<Insight["kind"]>("brief_next");
  const [editor, setEditor] = useState<Editor | null>(null);
  const [rejecting, setRejecting] = useState<Insight | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [links, setLinks] = useState<Record<string, HandoffLink>>({});
  const [revoked, setRevoked] = useState<Record<string, boolean>>({});
  const [history, setHistory] = useState<{ insight: Insight; decisions: InsightDecision[] } | null>(null);
  const [revoking, setRevoking] = useState<Insight | null>(null);
  const [publishing, setPublishing] = useState<Insight | null>(null);
  const [revokeReason, setRevokeReason] = useState("");
  const offline = !useOnlineStatus();
  const [unresolved, setUnresolved] = useState(false);
  const busyRef = useRef(false);
  const requests = useRequestLifecycle();

  const clearProtectedState = useCallback(() => {
    requests.abortAll();
    busyRef.current = false;
    setLecture(null);
    setInsights([]);
    setLinks({});
    setRevoked({});
    setHistory(null);
    setRevoking(null);
    setRevokeReason("");
    setEditor(null);
    setRejecting(null);
    setReason("");
    setError(null);
    setActionError(null);
    setMessage("");
    setUnresolved(false);
    setBusy(null);
    setLoading(true);
  }, [requests]);

  // A new login (here or in another tab) never reuses the previous account's draft or link.
  const { revision, acquire, current: currentSession, isCurrent, handleUnauthorized } = useProtectedProfessorSession({ requests, reset: clearProtectedState });

  const load = useCallback(async (): Promise<boolean> => {
    const session = acquire();
    if (!session) return false;
    const request = requests.begin("read");
    setLoading(true);
    setError(null);
    try {
      const [nextLecture, nextInsights] = await Promise.all([
        api.getLecture(session.accessToken, lectureId, request.signal),
        api.listInsights(session.accessToken, lectureId, request.signal),
      ]);
      if (!isCurrent(request, session)) return false;
      setLecture(nextLecture);
      setInsights(nextInsights);
      setRevoked({});
      // A material may have been edited and republished in another tab.
      // The list cannot prove that a previously issued link is still valid.
      setLinks({});
      setUnresolved(false);
      return true;
    } catch (caught) {
      if (!isCurrent(request, session)) return false;
      if (handleUnauthorized(caught)) return false;
      setError(errorKey(caught));
      return false;
    } finally {
      if (requests.isLive(request)) setLoading(false);
    }
  }, [lectureId, requests, acquire, isCurrent, handleUnauthorized]);

  useEffect(() => { void load(); }, [load, revision]);

  function replaceInsight(updated: Insight) {
    if (!updated || updated.lecture_id !== lectureId || typeof updated.insight_id !== "string") {
      throw new Error("Unexpected material response");
    }
    setInsights((current) => current.some((item) => item.insight_id === updated.insight_id)
      ? current.map((item) => item.insight_id === updated.insight_id ? updated : item)
      : [updated, ...current]);
    setLinks((current) => {
      const next = { ...current };
      delete next[updated.insight_id];
      return next;
    });
    setRevoked((current) => {
      const next = { ...current };
      delete next[updated.insight_id];
      return next;
    });
  }

  async function refresh() {
    if (busyRef.current || offline) return;
    const resolving = unresolved;
    if (await load() && resolving) {
      setActionError(null);
      setMessage("brief.resolved");
    }
  }

  async function run<T>(key: string, operation: (token: string, signal: AbortSignal) => Promise<T>, apply: (result: T) => void): Promise<void> {
    if (busyRef.current || offline || loading || unresolved || error) return;
    const session = currentSession();
    if (!session) return;
    busyRef.current = true;
    setBusy(key);
    setActionError(null);
    setMessage("");
    const request = requests.begin("mutation");
    const stillCurrent = () => isCurrent(request, session);
    try {
      const result = await operation(session.accessToken, request.signal);
      // Request callbacks must not change state until this session/lifecycle check.
      if (!stillCurrent()) return;
      apply(result);
    } catch (caught) {
      if (!stillCurrent()) return;
      if (handleUnauthorized(caught)) return;
      if (isUncertainOutcome(caught, { invalidResponse: true })) {
        // The server may have saved the change before the response was lost.
        // Close stale forms and discard capabilities; read once, never replay.
        setEditor(null);
        setRejecting(null);
        setReason("");
        setLinks({});
        setUnresolved(true);
        setActionError("brief.uncertain");
        if (await load() && stillCurrent()) {
          setActionError(null);
          setMessage("brief.resolved");
        }
        return;
      }
      setActionError(caught instanceof ApiError && caught.status === 422 ? "insight.validation" : errorKey(caught));
      if (caught instanceof ApiError && caught.status === 409) await load();
    } finally {
      if (requests.release("mutation", request)) {
        busyRef.current = false;
        if (requests.isLive(request)) setBusy(null);
      }
    }
  }

  async function generate() {
    if (lecture?.status !== "ended") return;
    await run("generate", (token, signal) => api.generateInsight(token, lectureId, { kind, max_concepts: 3 }, signal), (result) => {
      if (!result || !result.insight || result.insight.kind !== kind || result.insight.status !== "pending_approval" ||
        !["template", "prebaked", "live"].includes(result.source) || result.insight.source !== result.source) {
        throw new Error("Unexpected generation response");
      }
      replaceInsight(result.insight);
      setMessage("brief.generated");
    });
  }

  async function save(content: InsightContent, editReason: string) {
    if (!editor) return;
    await run("save", (token, signal) => editor.insight
      ? api.editInsight(token, lectureId, editor.insight.insight_id, { content, reason: editReason }, signal)
      : api.createInsight(token, lectureId, { kind: editor.kind, content }, signal), (updated) => {
      replaceInsight(updated);
      setMessage(editor.insight ? "brief.updated" : "brief.saved");
      setEditor(null);
    });
  }

  async function approve(insight: Insight) {
    await run(`${insight.insight_id}:approve`, (token, signal) => api.approveInsight(token, lectureId, insight.insight_id, signal), (updated) => {
      replaceInsight(updated);
      setMessage("brief.approved");
    });
  }

  async function reject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!rejecting || !reason.trim()) return;
    await run("reject", (token, signal) => api.rejectInsight(token, lectureId, rejecting.insight_id, reason.trim(), signal), (updated) => {
      replaceInsight(updated);
      setMessage("brief.rejected");
      setRejecting(null);
      setReason("");
    });
  }

  async function showHistory(insight: Insight) {
    await run(`${insight.insight_id}:history`, (token, signal) =>
      api.listInsightDecisions(token, lectureId, insight.insight_id, signal), (decisions) => {
      if (!Array.isArray(decisions)) throw new Error("Unexpected decision history response");
      setHistory({ insight, decisions });
    });
  }

  async function revoke(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!revoking || !revokeReason.trim()) return;
    const insight = revoking;
    await run(`${insight.insight_id}:revoke`, (token, signal) =>
      api.revokeHandoff(token, lectureId, insight.insight_id, revokeReason.trim(), signal), (result) => {
      if (!result || result.insight_id !== insight.insight_id || typeof result.revoked !== "number" || result.revoked < 1) {
        throw new Error("Unexpected Handoff revocation response");
      }
      setLinks((current) => {
        const next = { ...current };
        delete next[insight.insight_id];
        return next;
      });
      setRevoked((current) => ({ ...current, [insight.insight_id]: true }));
      setRevoking(null);
      setRevokeReason("");
      setMessage("brief.revoked");
    });
  }

  async function publish(insight: Insight) {
    await run(`${insight.insight_id}:publish`, (token, signal) => api.publishHandoff(token, lectureId, insight.insight_id, signal), (link) => {
      if (!link || link.insight_id !== insight.insight_id || typeof link.handoff_url !== "string") {
        throw new Error("Unexpected publication response");
      }
      setLinks((current) => ({ ...current, [insight.insight_id]: link }));
      setInsights((current) => current.map((item) => item.insight_id === insight.insight_id ? { ...item, status: "published" } : item));
      setMessage("brief.published");
    });
  }

  const visible = insights.filter((item) => item.kind === kind);
  const disabled = Boolean(busy) || offline || loading || unresolved || Boolean(error);
  const editorError = actionError ? <p role="alert" className="app-panel app-panel-rose mb-4 p-4 text-sm leading-6">{t(actionError)}</p> : null;
  const dateFormatter = { format: (date: Date) => formatDate(date, locale, { year: true, time: true }) };

  return <div className="app-page">
    <AppHeader variant="professor" current="lectures" />
    <main id="main" className="container-page py-7 sm:py-10">
      {/* The same opening as Live and Results: crumbs, the lecture as the title, then its tabs. */}
      <PageHeader
        crumbs={[
          { label: t("shell.nav.lectures"), href: "/lectures" },
          { label: lecture?.title ?? "…" },
        ]}
        title={lecture?.title ?? t("brief.title")}
        titleClassName="break-words"
        meta={lecture?.course_title ? <span className="break-words">{lecture.course_title}</span> : null}
        actions={<Button variant="secondary" disabled={Boolean(busy) || offline || loading} onClick={() => void refresh()}>
          <RefreshCw aria-hidden className="size-4" />{t("insight.refresh")}
        </Button>}
        tabs={lecture ? <LectureTabs lectureId={lectureId} current="recs" status={lecture.status} /> : null}
      />
      {/* The active tab names the section on screen; the outline still needs it. Until the lecture loads, the h1 says it. */}
      {lecture ? <h2 className="sr-only">{t("brief.title")}</h2> : null}
      <p className="mt-4 max-w-2xl text-base leading-7 text-muted">{t("brief.subtitle")}</p>
      {offline ? <p role="status" className="app-panel app-panel-rose mt-5 flex items-center gap-3 p-5 text-sm leading-6"><WifiOff aria-hidden className="size-5 shrink-0" />{t("brief.offline")}</p> : null}
      <p role="status" aria-live="polite" className="mt-4 text-sm font-semibold">{message ? t(message) : ""}</p>
      {!editor && !rejecting ? editorError : null}
      {loading ? <div role="status" aria-label={t("brief.loading")} className="app-panel mt-8 space-y-5 p-6 sm:p-8">
        <Skeleton className="h-14 w-full" /><Skeleton className="h-72 w-full" />
        <span className="sr-only">{t("brief.loading")}</span>
      </div> : error ? <div className="mt-8"><ErrorState
        title={t(error === "brief.notFound" ? "prof.live.notFoundTitle" : "brief.error")}
        body={t(error)}
        action={error === "brief.notFound"
          // A missing lecture will not appear on retry; lead back to the list instead.
          ? <Link href="/lectures" className={buttonClasses()}>{t("prof.live.backToLectures")}</Link>
          : <Button disabled={offline || Boolean(busy)} onClick={() => void refresh()}>{t("brief.retry")}</Button>} /></div> : lecture ? <>
        <div className="mb-7 mt-4 flex flex-wrap items-center justify-between gap-4">
          <div role="group" aria-label={t("insight.kind")} className="flex flex-wrap gap-2 rounded-2xl border border-border bg-surface/80 p-1.5">
            {(["brief_next", "handoff"] as const).map((value) => <button key={value} type="button" aria-pressed={kind === value}
              onClick={() => setKind(value)} className={cn("inline-flex min-h-11 items-center gap-2 rounded-xl px-4 text-sm font-semibold", kind === value ? "bg-primary-soft text-primary-strong" : "text-muted hover:bg-background")}>
              {value === "brief_next" ? <BookOpen aria-hidden className="size-4" /> : <FileText aria-hidden className="size-4" />}
              {t(`insight.kind.${value}`)}<span className="rounded-full bg-background px-2 text-sm">{insights.filter((item) => item.kind === value).length}</span>
            </button>)}
          </div>
          <div className="flex flex-wrap gap-3">
            {/* The first draft is the page's main action; once one exists, reviewing it is, and another draft steps back. */}
            <Button variant={visible.length > 0 ? "secondary" : "primary"} disabled={disabled || lecture.status !== "ended"} loading={busy === "generate"} onClick={() => void generate()}>
              <FilePlus2 aria-hidden className="size-4" />{t(kind === "handoff" ? "brief.generate.handoff" : "brief.generate.brief_next")}
            </Button>
            <Button variant="secondary" disabled={disabled} onClick={() => { setActionError(null); setEditor({ kind }); }}><Plus aria-hidden className="size-4" />{t("brief.new")}</Button>
          </div>
        </div>
        {lecture.status !== "ended" ? <p className="mt-3 text-sm text-muted">{t("brief.notEnded")}</p> : null}
        {insights.length >= 100 ? <p className="mt-3 text-sm text-muted">{t("brief.limit")}</p> : null}
        {/* Keys are for keyboard-and-pointer screens; the hint stays off phones, like the Kbd marks. */}
        {visible.length > 0 ? <p className="mt-3 hidden text-sm text-muted lg:block">{t("brief.keysHint")}</p> : null}
        <div className="mt-6 space-y-8">
          {/* How drafts work is said once, where there is nothing yet; each card then shows its source and status. */}
          {visible.length === 0 ? <EmptyState icon={<FileText aria-hidden className="size-6" />} title={t("brief.emptyTitle")} body={t("brief.manualNotice")} /> :
            visible.map((insight) => <InsightCard key={`${insight.insight_id}:${links[insight.insight_id]?.expires_at ?? ""}`} insight={insight} link={links[insight.insight_id]}
              disabled={disabled} busy={busy?.startsWith(`${insight.insight_id}:`) ? busy.split(":")[1] ?? null : null}
              onApprove={() => void approve(insight)} onEdit={() => { setActionError(null); setEditor({ kind: insight.kind, insight }); }}
              onReject={() => { setActionError(null); setReason(""); setRejecting(insight); }} onPublish={() => { setActionError(null); setPublishing(insight); }}
              onHistory={() => void showHistory(insight)} onRevoke={() => { setActionError(null); setRevoking(insight); }}
              revoked={Boolean(revoked[insight.insight_id])} />)}
        </div>
        {/* The course's own tools, after the work on this page rather than before it. */}
        <nav aria-label={t("teaching.related")} className="mt-10 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-border pt-5 text-sm text-muted">
          <span>{lecture.course_title ? t("teaching.inCourse", { course: lecture.course_title }) : t("teaching.related")}</span>
          <Link href={`/courses/${lecture.course_id}/memory`} className="inline-flex min-h-11 items-center font-semibold text-primary underline-offset-4 hover:underline">{t("teaching.cohort")}</Link>
          <Link href={`/courses/${lecture.course_id}/autonomy`} className="inline-flex min-h-11 items-center font-semibold text-primary underline-offset-4 hover:underline">{t("teaching.autonomy")}</Link>
        </nav>
      </> : null}
    </main>
    <Dialog open={Boolean(editor)} onClose={() => { if (!busyRef.current) setEditor(null); }} title={t(editor?.insight ? "insight.editTitle" : "insight.createTitle")}
      description={editor ? t(`insight.kind.${editor.kind}`) : undefined} closeLabel={t("common.close")} className="max-h-[90dvh] w-[min(94vw,700px)] overflow-y-auto">
      {editorError}
      {editor ? <InsightEditor key={editor.insight?.insight_id ?? editor.kind} initial={editor.insight} kind={editor.kind} busy={disabled} onSave={save} onCancel={() => setEditor(null)} /> : null}
    </Dialog>
    <Dialog open={Boolean(rejecting)} onClose={() => { if (!busyRef.current) setRejecting(null); }} title={t("insight.rejectTitle")}
      description={t("insight.rejectHint")} closeLabel={t("common.close")}>
      <form onSubmit={reject} className="space-y-4 pb-6">
        {editorError}
        {rejecting?.status === "published" ? <p className="rounded-xl bg-primary-soft p-3 text-sm">{t("brief.revokeNotice")}</p> : null}
        <Textarea label={t("insight.reason")} required maxLength={1000} value={reason} disabled={disabled} onChange={(event) => setReason(event.target.value)} />
        <div className="flex flex-wrap justify-end gap-3">
          <Button type="button" variant="secondary" disabled={Boolean(busy)} onClick={() => setRejecting(null)}>{t("insight.cancel")}</Button>
          <Button type="submit" variant="danger" disabled={disabled || !reason.trim()} loading={busy === "reject"}>{t("insight.confirmReject")}</Button>
        </div>
      </form>
    </Dialog>
    <Dialog open={Boolean(history)} onClose={() => setHistory(null)} title={t("brief.decisionHistory")}
      description={history?.insight.content.headline} closeLabel={t("common.close")} className="max-h-[90dvh] w-[min(94vw,700px)] overflow-y-auto">
      {history ? <div className="space-y-4 pb-6">
        {history.decisions.length === 0 ? <p className="app-panel app-panel-mint p-5 text-sm leading-6 text-muted">{t("brief.noDecisions")}</p> : history.decisions.map((decision) => <div key={decision.decision_id} className="app-panel app-panel-mint p-5 text-sm leading-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-semibold">{t(`insight.decision.${decision.action}`)}</p>
            <time dateTime={decision.created_at} className="text-xs font-medium text-muted">{dateFormatter.format(new Date(decision.created_at))}</time>
          </div>
          <p className="mt-2 text-muted">{t("brief.decisionTransition", { from: t(`insight.status.${decision.from_status}`), to: t(`insight.status.${decision.to_status}`) })}</p>
          {decision.reason ? <p className="mt-3 whitespace-pre-wrap break-words">{decision.reason}</p> : null}
        </div>)}
        <div className="flex justify-end"><Button variant="secondary" onClick={() => setHistory(null)}>{t("common.close")}</Button></div>
      </div> : null}
    </Dialog>
    {/* Publishing exposes material to anyone with the link, and a new link retires the old one: preview, then confirm. */}
    <Dialog open={Boolean(publishing)} onClose={() => setPublishing(null)}
      title={t(publishing?.status === "published" ? "brief.createLinkTitle" : "brief.publishTitle")}
      description={t("brief.publishPreview")} closeLabel={t("common.close")} className="max-h-[90dvh] w-[min(94vw,700px)] overflow-y-auto">
      {publishing ? <div className="space-y-4 pb-6">
        {publishing.status === "published" ? <p className="rounded-xl bg-primary-soft p-3 text-sm leading-6">{t("brief.createLinkWarning")}</p> : null}
        <div lang={lecture?.language} className="max-h-[50dvh] overflow-y-auto rounded-2xl border border-border p-4 sm:p-5">
          <InsightContentView content={publishing.content} audience="student" />
        </div>
        <div className="flex flex-wrap justify-end gap-3">
          <Button type="button" variant="secondary" onClick={() => setPublishing(null)}>{t("insight.cancel")}</Button>
          <Button type="button" disabled={disabled} onClick={() => { const target = publishing; setPublishing(null); void publish(target); }}>
            {t(publishing.status === "published" ? "brief.confirmCreateLink" : "brief.confirmPublish")}
          </Button>
        </div>
      </div> : null}
    </Dialog>
    <Dialog open={Boolean(revoking)} onClose={() => { if (!busyRef.current) setRevoking(null); }} title={t("brief.revokeLinkTitle")}
      description={t("brief.revokeLinkHint")} closeLabel={t("common.close")}>
      <form onSubmit={revoke} className="space-y-4 pb-6">
        {editorError}
        <Textarea label={t("insight.reason")} required maxLength={200} value={revokeReason} disabled={disabled}
          onChange={(event) => setRevokeReason(event.target.value)} />
        <div className="flex flex-wrap justify-end gap-3">
          <Button type="button" variant="secondary" disabled={Boolean(busy)} onClick={() => setRevoking(null)}>{t("insight.cancel")}</Button>
          <Button type="submit" disabled={disabled || !revokeReason.trim()} loading={busy === `${revoking?.insight_id}:revoke`}>{t("brief.confirmRevoke")}</Button>
        </div>
      </form>
    </Dialog>
  </div>;
}
