"use client";

import { LockKeyhole, RefreshCw, ShieldCheck, ShieldOff, SlidersHorizontal, WifiOff } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { AppHeader } from "@/components/app-header";
import { CourseTabs } from "@/components/shell/course-tabs";
import { PageHeader } from "@/components/shell/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { api, ApiError, type ConceptAutonomy, type Course } from "@/lib/api/client";
import { isUncertainOutcome } from "@/lib/api/errors";
import { useOnlineStatus } from "@/lib/hooks/use-online-status";
import { useProtectedProfessorSession } from "@/lib/hooks/use-professor-session";
import { useRequestLifecycle } from "@/lib/hooks/use-request-lifecycle";
import { useI18n } from "@/lib/i18n";
import { formatDate } from "@/lib/format-date";

function errorKey(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === "AUTONOMY_NOT_ELIGIBLE") return "autonomy.notEligibleError";
    if (error.status === 0) return "autonomy.network";
    if (error.status === 403) return "autonomy.forbidden";
    if (error.status === 404) return "autonomy.notFound";
    if (error.status === 422) return "autonomy.validation";
    if (error.status === 429) return "autonomy.rateLimit";
  }
  return "autonomy.error";
}

// The policy belongs to the course, so the page is addressed by the course.
// A new course gets an isolated request lifecycle and cannot inherit a pending decision.
export function AutonomyScreen({ courseId }: { courseId: string }) {
  return <AutonomyContent key={courseId} courseId={courseId} />;
}

function AutonomyContent({ courseId }: { courseId: string }) {
  const { t, locale } = useI18n();
  const [course, setCourse] = useState<Course | null>(null);
  const [policies, setPolicies] = useState<ConceptAutonomy[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [selected, setSelected] = useState<ConceptAutonomy | null>(null);
  const [busy, setBusy] = useState(false);
  const [lockAllOpen, setLockAllOpen] = useState(false);
  const offline = !useOnlineStatus();
  const [unresolved, setUnresolved] = useState(false);
  const busyRef = useRef(false);
  const requests = useRequestLifecycle();

  const clearProtectedState = useCallback(() => {
    requests.abortAll();
    busyRef.current = false;
    setCourse(null);
    setPolicies([]);
    setSelected(null);
    setLockAllOpen(false);
    setError(null);
    setActionError(null);
    setMessage(null);
    setUnresolved(false);
    setBusy(false);
    setLoading(true);
  }, [requests]);

  // A new login (here or in another tab) never reuses the previous account's selection.
  const { revision, acquire, current: currentSession, isCurrent, handleUnauthorized } = useProtectedProfessorSession({ requests, reset: clearProtectedState });

  const load = useCallback(async (): Promise<boolean> => {
    const session = acquire();
    if (!session) return false;
    const request = requests.begin("read");
    setLoading(true);
    setError(null);
    try {
      const [courses, nextPolicies] = await Promise.all([
        api.listCourses(session.accessToken, request.signal),
        api.listCourseConceptAutonomy(session.accessToken, courseId, request.signal),
      ]);
      if (!isCurrent(request, session)) return false;
      const nextCourse = courses.find((item) => item.id === courseId);
      if (!nextCourse) {
        setError("autonomy.notFound");
        return false;
      }
      setCourse(nextCourse);
      setPolicies(nextPolicies);
      setUnresolved(false);
      return true;
    } catch (caught) {
      if (!isCurrent(request, session)) return false;
      if (!handleUnauthorized(caught)) setError(errorKey(caught));
      return false;
    } finally {
      if (requests.isLive(request)) setLoading(false);
    }
  }, [courseId, requests, acquire, isCurrent, handleUnauthorized]);

  useEffect(() => { void load(); }, [load, revision]);

  async function refresh() {
    if (busyRef.current || offline) return;
    const resolving = unresolved;
    setActionError(null);
    setMessage(null);
    if (await load() && resolving) setMessage("autonomy.resolved");
  }

  async function confirm() {
    if (!selected || busyRef.current || loading || offline || unresolved || error) return;
    const session = currentSession();
    if (!session) return;
    busyRef.current = true;
    setBusy(true);
    setActionError(null);
    setMessage(null);
    const request = requests.begin("mutation");
    const mode = selected.mode === "locked" ? "whitelisted" : "locked";
    try {
      const updated = await api.updateCourseConceptAutonomy(session.accessToken, courseId, selected.concept_canonical_id, { mode }, request.signal);
      if (!isCurrent(request, session)) return;
      // Do not display success for an empty, unrelated or unrecognized response.
      if (!updated || updated.course_id !== courseId || updated.course_id !== selected.course_id ||
        updated.concept_canonical_id !== selected.concept_canonical_id ||
        (updated.mode !== "locked" && updated.mode !== "whitelisted")) throw new Error("Unexpected autonomy response");
      setPolicies((current) => current.map((item) => item.concept_canonical_id === updated.concept_canonical_id ? updated : item));
      setSelected(null);
      setMessage("autonomy.saved");
    } catch (caught) {
      if (!isCurrent(request, session)) return;
      if (handleUnauthorized(caught)) return;
      if (isUncertainOutcome(caught)) {
        setSelected(null);
        setUnresolved(true);
        setActionError("autonomy.uncertain");
        // A failed response can follow a successful save. Read, never replay, the mutation.
        if (await load() && requests.isLive(request)) {
          setActionError(null);
          setMessage("autonomy.resolved");
        }
      } else setActionError(errorKey(caught));
    } finally {
      if (requests.isLive(request)) {
        busyRef.current = false;
        setBusy(false);
      }
    }
  }

  // Locking is always permitted, so there is a way to stop everything at once; allowing stays one concept at a time.
  async function lockAll() {
    if (busyRef.current || loading || offline || unresolved || error) return;
    const session = currentSession();
    if (!session) return;
    const allowed = policies.filter((policy) => policy.mode === "whitelisted");
    busyRef.current = true;
    setBusy(true);
    setActionError(null);
    setMessage(null);
    const request = requests.begin("mutation");
    let failed = false;
    try {
      // One at a time: each switch is checked against the server's answer before the next.
      for (const policy of allowed) {
        try {
          const updated = await api.updateCourseConceptAutonomy(session.accessToken, courseId, policy.concept_canonical_id, { mode: "locked" }, request.signal);
          if (!isCurrent(request, session)) return;
          if (!updated || updated.course_id !== courseId || updated.concept_canonical_id !== policy.concept_canonical_id || updated.mode !== "locked") {
            failed = true;
            continue;
          }
          setPolicies((current) => current.map((item) => item.concept_canonical_id === updated.concept_canonical_id ? updated : item));
        } catch (caught) {
          if (!isCurrent(request, session)) return;
          if (handleUnauthorized(caught)) return;
          failed = true;
        }
      }
      setLockAllOpen(false);
      if (failed) {
        setActionError("autonomy.lockAllPartial");
        // Read, never replay: the list shows what the server actually holds.
        await load();
      } else setMessage("autonomy.lockedAll");
    } finally {
      if (requests.isLive(request)) {
        busyRef.current = false;
        setBusy(false);
      }
    }
  }

  const disabled = busy || loading || offline || unresolved || Boolean(error);
  const courseTitle = course?.title ?? t("autonomy.courseFallback");
  const courseNotice = course ? t("autonomy.courseNotice", { course: courseTitle }) : "";
  const allowedCount = policies.filter((policy) => policy.mode === "whitelisted").length;
  const dateFormatter = { format: (date: Date) => formatDate(date, locale, { year: true, time: true }) };

  return <div className="app-page">
    <AppHeader variant="professor" current="courses" />
    <main id="main" className="container-page py-7 sm:py-10">
      {/* The same opening as the course's other tabs: the course is the title, the tab names the section. */}
      <PageHeader
        crumbs={[
          { label: t("courses.title"), href: "/courses" },
          { label: course?.title ?? "…", href: `/courses/${courseId}` },
          { label: t("teaching.autonomy") },
        ]}
        title={course?.title ?? t("teaching.autonomy")}
        actions={<Button variant="secondary" disabled={busy || loading || offline || Boolean(selected) || lockAllOpen} onClick={() => void refresh()}>
          <RefreshCw aria-hidden className="size-4" />{t("autonomy.refresh")}
        </Button>}
        tabs={<CourseTabs courseId={courseId} current="autonomy" />}
      />
      <p className="mt-4 max-w-2xl text-base leading-7 text-muted">{t("autonomy.subtitle")}</p>
      {offline ? <p role="status" className="app-panel mt-5 flex items-center gap-3 p-5 text-sm leading-6"><WifiOff aria-hidden className="size-5 shrink-0" />{t("autonomy.offline")}</p> : null}
      <p role="status" aria-live="polite" className="mt-4 text-sm font-semibold">{message ? t(message) : ""}</p>
      {!selected && actionError ? <p role="alert" className="app-panel app-panel-rose mt-4 p-5 text-sm leading-6">{t(actionError)}</p> : null}
      {loading ? <div role="status" aria-label={t("autonomy.loading")} className="mt-8 space-y-4">
        <Skeleton className="h-24 w-full" /><Skeleton className="h-52 w-full" /><span className="sr-only">{t("autonomy.loading")}</span>
      </div> : error ? <div className="mt-8"><ErrorState title={t("autonomy.errorTitle")} body={t(error)} action={<Button disabled={offline || busy} onClick={() => void refresh()}>{t("autonomy.retry")}</Button>} /></div> : course ? <>
        <section aria-label={t("autonomy.title")} className="app-panel app-panel-mint mt-7 p-6 text-sm leading-7 sm:p-7">
          <div className="flex items-start gap-3"><SlidersHorizontal aria-hidden className="mt-0.5 size-5 shrink-0 text-primary" /><p className="font-medium">{courseNotice}</p></div>
          <p className="mt-3 text-muted">{t("autonomy.policyNotice")}</p>
          {/* The rule is the same for every concept: said once here, pointed to from each locked row. */}
          <p id="autonomy-requirements" className="mt-2 text-muted">{t("autonomy.eligibility.requirements")}</p>
          <p className="mt-2 text-muted">{t("autonomy.counterNotice")}</p>
          {allowedCount > 0 ? <Button variant="secondary" className="mt-4" disabled={disabled} onClick={() => { setActionError(null); setMessage(null); setLockAllOpen(true); }}>
            <LockKeyhole aria-hidden className="size-4" />{t("autonomy.lockAll")}
          </Button> : null}
        </section>
        {policies.length === 0 ? <div className="mt-6"><EmptyState icon={<LockKeyhole aria-hidden className="size-6" />} title={t("autonomy.emptyTitle")} body={t("autonomy.emptyBody")} /></div> :
          // One row per concept, ruled rather than boxed: state, standing and the one action side by side.
          <ul className="mt-6 divide-y divide-border border-y border-border">
            {policies.map((policy) => <li key={policy.concept_canonical_id}>
              <article aria-labelledby={`concept-${policy.concept_canonical_id}`} className="grid gap-x-6 gap-y-3 py-5 md:grid-cols-[minmax(0,1fr)_auto_auto] md:items-center">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <h2 id={`concept-${policy.concept_canonical_id}`} className="break-words text-lg font-semibold">{policy.concept_title}</h2>
                    <Badge tone={policy.mode === "locked" ? "neutral" : "primary"}>{policy.mode === "locked" ? <LockKeyhole aria-hidden className="size-3.5" /> : <ShieldCheck aria-hidden className="size-3.5" />}{t(`autonomy.mode.${policy.mode}`)}</Badge>
                  </div>
                  <p className="mt-1 flex flex-wrap gap-x-2 text-sm leading-6 text-muted">
                    <span className={policy.eligible ? "font-medium text-foreground" : undefined}>{t(policy.eligible ? "autonomy.eligibility.ready" : "autonomy.eligibility.notReady")}</span>
                    {policy.observation_started_at ? <><span aria-hidden>·</span><span>{t("autonomy.eligibility.observation", { date: dateFormatter.format(new Date(policy.observation_started_at)) })}</span></> : null}
                    {policy.whitelisted_at ? <><span aria-hidden>·</span><span>{t("autonomy.eligibility.whitelisted", { date: dateFormatter.format(new Date(policy.whitelisted_at)) })}</span></> : null}
                  </p>
                  {policy.policy_reason ? <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-6 text-muted">{t("autonomy.eligibility.reason", { reason: policy.policy_reason })}</p> : null}
                </div>
                <div className="text-sm md:text-right">
                  <dl className="flex flex-wrap gap-x-4 gap-y-1 md:justify-end">
                    <div className="flex gap-1.5"><dt className="text-muted">{t("autonomy.approvals")}</dt><dd className="font-semibold tabular-nums">{policy.approvals}</dd></div>
                    <div className="flex gap-1.5"><dt className="text-muted">{t("autonomy.rejections")}</dt><dd className="font-semibold tabular-nums">{policy.rejections}</dd></div>
                  </dl>
                  <p className="mt-1 text-xs text-muted">{policy.updated_at ? t("autonomy.updated", { date: dateFormatter.format(new Date(policy.updated_at)) }) : t("autonomy.default")}</p>
                </div>
                {/* The server refuses a concept that has not met the requirements; say why instead of failing. */}
                {/* Only a concept that can be allowed gets the filled button; the rest stay quiet. */}
                <Button variant={policy.mode === "locked" && policy.eligible ? "primary" : "secondary"} className="justify-self-start md:justify-self-end" disabled={disabled || (policy.mode === "locked" && !policy.eligible)}
                  aria-describedby={policy.mode === "locked" && !policy.eligible ? "autonomy-requirements" : undefined}
                  onClick={() => { setActionError(null); setMessage(null); setSelected(policy); }}>
                  {policy.mode === "locked" ? <ShieldCheck aria-hidden className="size-4" /> : <ShieldOff aria-hidden className="size-4" />}{t(policy.mode === "locked" ? "autonomy.allow" : "autonomy.revoke")}
                </Button>
              </article>
            </li>)}
          </ul>}
      </> : null}
    </main>
    <Dialog open={Boolean(selected)} onClose={() => { if (!busyRef.current) setSelected(null); }} closeLabel={t("common.close")}
      title={t(selected?.mode === "locked" ? "autonomy.confirmAllowTitle" : "autonomy.confirmRevokeTitle")}
      description={selected?.concept_title}>
      <div className="space-y-4 pb-5 text-sm leading-6">
        <p className="rounded-xl bg-primary-soft p-3 font-medium">{courseNotice}</p>
        <p>{t(selected?.mode === "locked" ? "autonomy.allowExplanation" : "autonomy.revokeExplanation")}</p>
        {selected && actionError ? <p role="alert" className="rounded-xl border border-border p-3">{t(actionError)}</p> : null}
        {offline ? <p role="status">{t("autonomy.offline")}</p> : null}
        <div className="flex flex-wrap justify-end gap-3">
          <Button variant="secondary" disabled={busy} onClick={() => setSelected(null)}>{t("autonomy.cancel")}</Button>
          <Button disabled={disabled} loading={busy} onClick={() => void confirm()}>{t(selected?.mode === "locked" ? "autonomy.confirmAllow" : "autonomy.confirmRevoke")}</Button>
        </div>
      </div>
    </Dialog>
    <Dialog open={lockAllOpen} onClose={() => { if (!busyRef.current) setLockAllOpen(false); }} closeLabel={t("common.close")}
      title={t("autonomy.lockAllTitle")} description={course?.title}>
      <div className="space-y-4 pb-5 text-sm leading-6">
        <p>{t("autonomy.lockAllBody", { course: courseTitle })}</p>
        {offline ? <p role="status">{t("autonomy.offline")}</p> : null}
        <div className="flex flex-wrap justify-end gap-3">
          <Button variant="secondary" data-autofocus disabled={busy} onClick={() => setLockAllOpen(false)}>{t("autonomy.cancel")}</Button>
          <Button disabled={disabled} loading={busy} onClick={() => void lockAll()}><LockKeyhole aria-hidden className="size-4" />{t("autonomy.lockAllConfirm")}</Button>
        </div>
      </div>
    </Dialog>
  </div>;
}
