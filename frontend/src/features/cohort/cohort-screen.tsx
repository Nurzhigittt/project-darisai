"use client";

import { ChartNoAxesCombined, Info, RefreshCw, WifiOff } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import { AppHeader } from "@/components/app-header";
import { CourseTabs } from "@/components/shell/course-tabs";
import { PageHeader } from "@/components/shell/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { api, ApiError, type CohortMemory } from "@/lib/api/client";
import { isUnauthorized } from "@/lib/api/errors";
import { getProfessorSession, PROFESSOR_SESSION_KEY } from "@/lib/auth/professor";
import { useOnlineStatus } from "@/lib/hooks/use-online-status";
import { useProfessorSession } from "@/lib/hooks/use-professor-session";
import { useRequestLifecycle } from "@/lib/hooks/use-request-lifecycle";
import { useI18n } from "@/lib/i18n";
import { formatDate } from "@/lib/format-date";

function errorKey(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 0) return "cohort.network";
    if (error.status === 403 || error.status === 404 || error.status === 422) return "cohort.unavailable";
    if (error.status === 429) return "cohort.rateLimit";
  }
  return "cohort.genericError";
}

function MetricCell({ label, value, percent = false, shade = false }: { label: string; value?: number | null; percent?: boolean; shade?: boolean }) {
  const { locale, t } = useI18n();
  const present = typeof value === "number" && Number.isFinite(value);
  const number = present ? new Intl.NumberFormat(locale, {
    style: percent ? "percent" : "decimal", maximumFractionDigits: percent ? 2 : 4,
  }).format(value) : null;
  const tint = present && shade ? Math.min(1, Math.max(0, value)) * 0.22 : 0;

  // Under 1024 px the cell is a labelled tile; the visible label repeats the column header, so it stays out of the cell's name.
  return <td role="cell" className="border-t border-border p-4 text-center tabular-nums text-foreground max-lg:flex max-lg:flex-col max-lg:justify-between max-lg:gap-1 max-lg:rounded-xl max-lg:border-0 max-lg:px-3 max-lg:py-2.5 max-lg:text-left" style={{ backgroundColor: `rgb(var(--primary-rgb) / ${tint})` }}>
    <span aria-hidden className="text-xs leading-5 text-muted lg:hidden">{label}</span>
    <span className="max-lg:text-base max-lg:font-semibold">{number ?? <><span aria-hidden>—</span><span className="sr-only">{t("cohort.noValue")}</span></>}</span>
  </td>;
}

function StructuralGaps({ memory }: { memory: CohortMemory }) {
  const { locale, t } = useI18n();
  // Only gaps derived from real lecture data are shown. Synthetic or mixed rows
  // must never reach the professor, even if an older backend still returns them.
  const gaps = (memory.structural_gaps ?? []).filter((gap) => gap.provenance === "observed");
  if (gaps.length === 0) return null;
  const percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0 });
  return <section className="mt-10" aria-labelledby="cohort-structural-title">
    <h2 id="cohort-structural-title" className="text-2xl font-semibold">{t("cohort.structuralTitle")}</h2>
    <p className="mt-2 max-w-3xl text-sm leading-6 text-muted">{t("cohort.structuralIntro")}</p>
    <div className="mt-6 grid gap-5 md:grid-cols-2">
      {gaps.map((gap) => <article key={gap.concept_canonical_id} className="app-panel app-panel-rose min-w-0 p-6 sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="break-words text-xl font-semibold leading-7">{gap.concept_title}</h3>
          </div>
          <Badge tone="positive">{t("cohort.provenance.observed")}</Badge>
        </div>
        <p className="mt-5 border-t border-border/70 pt-5 text-sm font-semibold leading-7">{t("cohort.structuralShare", { min: percent.format(gap.min_confused_share), max: percent.format(gap.max_confused_share) })}</p>
        <p className="mt-2 break-words text-sm leading-7 text-muted">{t("cohort.structuralTerms", { terms: gap.terms.join(" → ") })}</p>
        <p className="mt-3 text-xs leading-6 text-muted">{t("cohort.structuralRule", { terms: gap.consecutive_terms, share: percent.format(0.6) })}</p>
      </article>)}
    </div>
  </section>;
}

function CohortTable({ memory }: { memory: CohortMemory }) {
  const { t } = useI18n();
  // Older backends only named concepts through structural gaps; keep that as a fallback.
  const gapTitles = new Map((memory.structural_gaps ?? []).filter((gap) => gap.provenance === "observed").map((gap) => [gap.concept_canonical_id, gap.concept_title]));
  const titleOf = (concept: CohortMemory["concepts"][number]) =>
    concept.concept_title?.trim() || gapTitles.get(concept.concept_canonical_id) || t("cohort.untitled");
  // When every concept has the same number of lectures, a column repeating it adds nothing; say it once above.
  const shown = memory.concepts.filter((concept) => concept.status !== "insufficient_history");
  const lectureCounts = new Set(shown.map((concept) => concept.observed_lectures));
  const sharedLectures = shown.length > 1 && lectureCounts.size === 1 ? shown[0]?.observed_lectures ?? null : null;
  const columns = ["concept", ...(sharedLectures === null ? ["lectures"] : []), "events", "signalShare", "clusterShare", "peak"];
  const scroller = useRef<HTMLDivElement>(null);
  const [overflowing, setOverflowing] = useState(false);
  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const measure = () => setOverflowing(element.scrollWidth > element.clientWidth + 1);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return <section className="app-panel mt-7 p-5 sm:p-8" aria-labelledby="cohort-table-title">
    <h2 id="cohort-table-title" className="text-2xl font-semibold">{t("cohort.tableTitle")}</h2>
    <p className="mt-2 text-sm leading-6 text-muted">{t("cohort.identifiers")}{sharedLectures !== null ? ` ${t("cohort.lecturesAll", { count: sharedLectures })}` : ""}</p>
    {overflowing ? <p id="cohort-scroll-hint" className="mt-1 text-sm leading-6 text-muted">{t("cohort.scroll")}</p> : null}
    {/* Focusable only when it scrolls, so a keyboard can reach the hidden columns. */}
    <div ref={scroller} role="region" aria-label={t("cohort.tableRegion")} aria-describedby={overflowing ? "cohort-scroll-hint" : undefined} tabIndex={overflowing ? 0 : undefined}
      className="relative mt-6 max-w-full overflow-x-auto border-y border-border focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-focus">
      {/* Explicit roles keep the table announced as one when narrow screens restyle it into stacked rows. */}
      <table role="table" className="w-full border-collapse text-sm max-lg:block">
        <caption className="sr-only">{t("cohort.tableTitle")}. {t("cohort.denominator")}</caption>
        <thead role="rowgroup" className="max-lg:sr-only">
          <tr role="row" className="bg-primary-soft/45 text-left align-bottom">
            {columns.map((column, index) =>
              <th key={column} scope="col" role="columnheader" className={`px-4 py-5 font-semibold leading-5 ${index === 0 ? "w-64" : "text-center"}`}>{t(`cohort.${column}`)}</th>)}
          </tr>
        </thead>
        <tbody role="rowgroup" className="max-lg:block">
          {memory.concepts.map((concept) => <tr key={concept.concept_canonical_id} role="row" className="max-lg:grid max-lg:grid-cols-2 max-lg:gap-2 sm:max-lg:grid-cols-[repeat(auto-fit,minmax(10rem,1fr))] max-lg:border-t max-lg:border-border max-lg:py-4 max-lg:first:border-t-0">
            <th scope="row" role="rowheader" className="border-t border-border p-4 text-left align-top font-normal max-lg:col-span-full max-lg:border-0 max-lg:p-0 max-lg:pb-1">
              <span className="block break-words text-sm font-semibold leading-6 max-lg:text-base">{titleOf(concept)}</span>
              {concept.status === "insufficient_history" ? <span className="mt-2 block text-xs font-semibold text-muted">{t("cohort.insufficient")}</span> : null}
            </th>
            {concept.status === "insufficient_history"
              // Status takes precedence even if a malformed response contains forbidden values.
              ? <td role="cell" colSpan={columns.length - 1} className="border-t border-border bg-background/60 p-4 text-center text-muted max-lg:col-span-full max-lg:block max-lg:rounded-xl max-lg:border-0 max-lg:px-3 max-lg:py-2.5 max-lg:text-left">{t("cohort.suppressed")}</td>
              : <>
                {sharedLectures === null ? <MetricCell label={t("cohort.lectures")} value={concept.observed_lectures} /> : null}
                <MetricCell label={t("cohort.events")} value={concept.mean_signal_events_per_lecture} />
                <MetricCell label={t("cohort.signalShare")} value={concept.signal_observed_lecture_share} percent shade />
                <MetricCell label={t("cohort.clusterShare")} value={concept.cluster_observed_lecture_share} percent shade />
                <MetricCell label={t("cohort.peak")} value={concept.mean_cluster_peak_intensity} shade />
              </>}
          </tr>)}
        </tbody>
      </table>
    </div>
    <div className="mt-5 grid gap-5 rounded-2xl bg-background/45 p-4 text-sm leading-6 text-muted sm:grid-cols-2">
      <div><p>{t("cohort.denominator")}</p><p className="mt-1">{t("cohort.valuesLegend")}</p></div>
      <div>
        <div aria-hidden className="mb-2 flex max-w-xs items-center gap-3 text-xs tabular-nums">
          <span>{t("cohort.scaleLow")}</span>
          <span className="h-3 flex-1 rounded-full border border-border" style={{ background: "linear-gradient(to right, rgb(var(--primary-rgb) / 0), rgb(var(--primary-rgb) / 0.22))" }} />
          <span>{t("cohort.scaleHigh")}</span>
        </div>
        <p>{t("cohort.shadingLegend")}</p>
      </div>
    </div>
    {memory.concepts.length >= 200 ? <p className="mt-4 text-sm font-semibold text-muted">{t("cohort.limit")}</p> : null}
  </section>;
}

export function CohortScreen({ courseId }: { courseId: string }) {
  const { locale, t } = useI18n();
  const router = useRouter();
  const professor = useProfessorSession();
  const requests = useRequestLifecycle();
  const offline = !useOnlineStatus();
  const [memory, setMemory] = useState<CohortMemory | null>(null);
  const [courseTitle, setCourseTitle] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const clearReport = useCallback(() => {
    requests.abortAll();
    setMemory(null);
    setCourseTitle(null);
    setError(null);
  }, [requests]);

  const expireSession = useCallback(() => {
    clearReport();
    professor.expireSession();
  }, [clearReport, professor]);

  const ignoreChangedSession = useCallback((expectedToken: string): boolean => {
    const current = getProfessorSession();
    if (current?.accessToken === expectedToken) return false;
    if (!current) { expireSession(); return true; }
    // An old request must neither expose the previous professor's report nor
    // invalidate a newer sign-in when the storage event has not arrived yet.
    clearReport();
    router.replace("/lectures");
    return true;
  }, [clearReport, expireSession, router]);

  const load = useCallback(async () => {
    const session = getProfessorSession();
    if (!session) { expireSession(); return; }
    const request = requests.begin("read");
    setLoading(true);
    setMemory(null);
    setCourseTitle(null);
    setError(null);
    try {
      const [nextMemory, courses] = await Promise.all([
        api.getCohortMemory(session.accessToken, courseId, request.signal),
        api.listCourses(session.accessToken, request.signal),
      ]);
      if (!requests.isLive(request)) return;
      if (ignoreChangedSession(session.accessToken)) return;
      const course = courses.find((item) => item.id === courseId);
      if (!course) throw new ApiError(404, "NOT_FOUND", "Course not found.");
      setMemory(nextMemory);
      setCourseTitle(course.title);
    } catch (caught) {
      if (!requests.isLive(request)) return;
      if (ignoreChangedSession(session.accessToken)) return;
      if (isUnauthorized(caught)) { expireSession(); return; }
      setError(errorKey(caught));
    } finally {
      if (requests.isLive(request)) setLoading(false);
    }
  }, [courseId, requests, expireSession, ignoreChangedSession]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    // Signing out in another tab must also clear the protected report here.
    const updateSession = (event: StorageEvent) => {
      if (event.key !== PROFESSOR_SESSION_KEY && event.key !== null) return;
      if (!getProfessorSession()) expireSession();
      else void load();
    };
    window.addEventListener("storage", updateSession);
    return () => window.removeEventListener("storage", updateSession);
  }, [expireSession, load]);

  const generated = memory ? new Date(memory.generated_at) : null;
  const generatedLabel = generated && Number.isFinite(generated.getTime())
    ? formatDate(generated, locale, { year: true, time: true }) : null;

  return <div className="app-page">
    <AppHeader variant="professor" current="courses" onSignOut={expireSession} />
    <main id="main" className="container-page py-7 sm:py-10">
      <PageHeader
        crumbs={[{ label: t("courses.title"), href: "/courses" }, { label: courseTitle ?? "…", href: `/courses/${courseId}` }, { label: t("course.tabs.history") }]}
        title={courseTitle ?? t("cohort.title")}
        actions={<Button variant="secondary" disabled={loading || offline} onClick={() => void load()}><RefreshCw aria-hidden className="size-4" />{t("cohort.refresh")}</Button>}
        tabs={<CourseTabs courseId={courseId} current="history" />}
      />
      <p className="mt-4 max-w-2xl text-base leading-7 text-muted">{t("cohort.subtitle")}</p>
      {offline ? <p role="status" className="app-panel mt-5 flex items-center gap-3 p-5 text-sm leading-6"><WifiOff aria-hidden className="size-5 shrink-0" />{t("cohort.offline")}</p> : null}
      {loading ? <div role="status" aria-label={t("cohort.loading")} className="mt-8 space-y-4">
        <Skeleton className="h-24 w-full" /><Skeleton className="h-72 w-full" /><span className="sr-only">{t("cohort.loading")}</span>
      </div> : error ? <div className="mt-8"><ErrorState title={t("cohort.error")} body={t(error)} action={<Button disabled={offline} onClick={() => void load()}>{t("cohort.retry")}</Button>} /></div> : memory ? <>
        <div className="app-panel app-panel-mint mt-7 flex items-start gap-4 p-6 text-sm leading-7 sm:p-7">
          <Info aria-hidden className="mt-0.5 size-5 shrink-0 text-primary" />
          <div><p>{t("cohort.interpretation")}</p><p className="mt-2 text-muted">{t("cohort.thresholds", { lectures: memory.minimum_lectures_required, participants: memory.minimum_participants_per_lecture })}</p></div>
        </div>
        {memory.concepts.length === 0 ? <div className="mt-8"><EmptyState icon={<ChartNoAxesCombined aria-hidden className="size-6" />} title={t("cohort.emptyTitle")} body={t("cohort.emptyBody")} /></div> : <CohortTable memory={memory} />}
        <StructuralGaps memory={memory} />
        {generatedLabel ? <p className="mt-6 text-xs text-muted">{t("cohort.generated")}: <time dateTime={memory.generated_at}>{generatedLabel}</time></p> : null}
      </> : null}
    </main>
  </div>;
}
