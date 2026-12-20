"use client";

import { ChartLine, Info, ListChecks } from "lucide-react";
import Link from "next/link";
import { useCallback, useState } from "react";

import { AppHeader } from "@/components/app-header";
import { Breadcrumbs } from "@/components/shell/breadcrumbs";
import { LectureTabs } from "@/components/shell/lecture-tabs";
import { PageHeader } from "@/components/shell/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { api, type Summary } from "@/lib/api/client";
import { SKIP_REQUEST, useApiResource, type RequestResult } from "@/lib/hooks/use-api-resource";
import { useProfessorSession } from "@/lib/hooks/use-professor-session";
import { useI18n } from "@/lib/i18n";
import { formatDuration, formatOffset } from "@/lib/utils";

import { SignalsChart } from "./signals-chart";
import styles from "./summary.module.css";

/** Moments are searched only when at least this many people are connected (backend MIN_ACTIVE_FOR_CLUSTER). */
const MIN_CONNECTED = 3;

/** Peak intensity is relative to the cluster threshold, so it is shown as a word, never a percentage of students. */
function strengthOf(intensity: number): "strong" | "moderate" | "mild" {
  if (intensity >= 0.75) return "strong";
  if (intensity >= 0.4) return "moderate";
  return "mild";
}

export function LectureSummaryScreen({ lectureId }: { lectureId: string }) {
  const { t, tn } = useI18n();
  const { requireSession, handleUnauthorized } = useProfessorSession();
  const load = useCallback(async (): Promise<RequestResult<Summary>> => {
    const session = requireSession();
    return session ? api.getSummary(session.accessToken, lectureId) : SKIP_REQUEST;
  }, [lectureId, requireSession]);
  const { data: summary, loading, error, reload } = useApiResource(load, { handleError: handleUnauthorized });

  const minutes = summary ? t("shell.minutes", { count: Math.max(1, Math.round(summary.duration_ms / 60_000)) }) : "";
  // A 20-second lecture must not read "in 1 min"; it gets its own full sentence.
  const short = (summary?.duration_ms ?? 0) < 60_000;
  const tooFew =
    summary?.peak_active_participants != null && summary.peak_active_participants < MIN_CONNECTED;
  const moments = summary?.clarification_moments ?? [];
  const [highlight, setHighlight] = useState<string | null>(null);

  function showMoment(id: string) {
    const next = highlight === id ? null : id;
    setHighlight(next);
    if (!next) return;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    document.getElementById("chart-title")?.scrollIntoView?.({ behavior: reduce ? "auto" : "smooth", block: "start" });
  }

  return (
    <div className="app-page min-h-dvh">
      <AppHeader variant="professor" current="lectures" />
      <main id="main" className={`container-page py-7 sm:py-10 ${styles.main}`}>
        {loading || error || !summary ? <Breadcrumbs items={[{ label: t("shell.nav.lectures"), href: "/lectures" }, { label: summary?.title ?? "…" }]} /> : null}

        {loading ? (
          <div className="mt-6 space-y-4">
            <Skeleton className="h-12 w-2/3" />
            <Skeleton className="h-36 w-full rounded-[20px]" />
            <Skeleton className="h-64 w-full rounded-[20px]" />
          </div>
        ) : error || !summary ? (
          <div className="mt-8">
            <ErrorState
              title={t("errors.generic")}
              body={t("errors.notFound")}
              action={<Button onClick={() => void reload()}>{t("common.retry")}</Button>}
            />
          </div>
        ) : (
          <>
            <PageHeader
              crumbs={[{ label: t("shell.nav.lectures"), href: "/lectures" }, { label: summary.title }]}
              title={summary.title}
              titleClassName="break-words"
              meta={summary.course_title ? <span className="break-words">{summary.course_title}</span> : null}
              badge={summary.status !== "ended" ? <Badge tone="positive">{t("student.live")}</Badge> : null}
              tabs={<LectureTabs lectureId={lectureId} current="results" status={summary.status} />}
            />

            <section className={`app-hero ${styles.lead}`} aria-labelledby="results-lead">
              <p id="results-lead" className={styles.leadSentence}>
                {t(short ? "results.leadShort" : "results.lead", { signals: tn("shell.count.signals", summary.accepted_signals), minutes })}{" "}
                {tooFew
                  ? t("results.fewTitle")
                  : moments.length > 0
                    ? t("results.momentsCount", { count: moments.length })
                    : t("results.noMoments")}
              </p>
              <dl className={styles.stats}>
                <div>
                  <dt>{t("results.statDuration")}</dt>
                  <dd>{formatDuration(summary.duration_ms)}</dd>
                </div>
                <div data-testid="accepted-signals">
                  <dt>{t("results.statSignals")}</dt>
                  <dd>{summary.accepted_signals}</dd>
                </div>
                <div>
                  <dt>{t("results.statSenders")}</dt>
                  <dd>{summary.unique_participants ?? "—"}</dd>
                </div>
                <div>
                  <dt>{t("results.statPeak")}</dt>
                  <dd>{summary.peak_active_participants ?? "—"}</dd>
                </div>
              </dl>
            </section>

            <section className={`app-panel mt-6 ${styles.section}`} aria-labelledby="moments-title">
              <h2 id="moments-title" className="text-xl font-semibold">{t("summary.moments")}</h2>
              {tooFew ? (
                <p className="mt-3 max-w-3xl leading-7 text-muted">{t("results.fewBody")}</p>
              ) : moments.length === 0 ? (
                <p className="mt-3 max-w-3xl leading-7 text-muted">{t("results.noMoments")}</p>
              ) : (
                <ul className="mt-4 divide-y divide-border">
                  {moments.map((moment) => (
                    <li key={moment.cluster_id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
                      <button
                        type="button"
                        aria-pressed={highlight === moment.cluster_id}
                        aria-controls="signals-chart"
                        onClick={() => showMoment(moment.cluster_id)}
                        className="app-moment-pill min-h-11 gap-1.5 tabular-nums hover:bg-moment/20 aria-pressed:ring-2 aria-pressed:ring-moment aria-pressed:ring-offset-2 aria-pressed:ring-offset-surface"
                      >
                        <ChartLine aria-hidden className="size-4" />
                        {formatOffset(moment.start_ms)}–{moment.end_ms ? formatOffset(moment.end_ms) : t("student.live")}
                        <span className="sr-only">. {t("results.showOnChart")}</span>
                      </button>
                      <span className="text-sm text-muted">
                        {t("results.momentLine", {
                          unique: moment.unique_tokens,
                          strength: t(`results.strength.${strengthOf(moment.peak_intensity)}`),
                        })}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {!tooFew && moments.length > 0 ? (
                <p className="mt-3 max-w-3xl text-xs leading-5 text-muted">{t("results.strengthNote")}</p>
              ) : null}
            </section>

            <section className={`app-panel mt-6 ${styles.section}`} aria-labelledby="chart-title">
              <h2 id="chart-title" className="text-xl font-semibold">{t("results.chartTitle")}</h2>
              {summary.timeline.length === 0 ? (
                <p className="mt-3 text-muted">{t("summary.noBuckets")}</p>
              ) : (
                <div id="signals-chart" className="mt-4">
                  <SignalsChart summary={summary} highlight={highlight} />
                </div>
              )}
              <p className="mt-4 flex items-start gap-2 text-xs leading-5 text-muted">
                <Info aria-hidden className="mt-0.5 size-4 shrink-0" />
                <span>
                  {t("summary.note")} {t("results.chartNote")}
                </span>
              </p>
            </section>

            {moments.length === 0 ? (
              <p className="mt-6 max-w-3xl text-sm leading-6 text-muted">
                {t("results.nextEmpty")}{" "}
                {summary.status === "ended" ? (
                  <Link href={`/lectures/${lectureId}/recommendations`} className="font-semibold text-primary underline underline-offset-4">
                    {t("results.goRecs")}
                  </Link>
                ) : null}
              </p>
            ) : (
            <section className={styles.brief} aria-labelledby="next-class">
              <div className={styles.briefIcon}>
                <ListChecks aria-hidden className="size-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h2 id="next-class" className="text-xl font-semibold">{t("results.nextTitle")}</h2>
                <p className="mt-1.5 max-w-2xl text-sm leading-6">{t("results.nextBody")}</p>
              </div>
              <div className={styles.briefActions}>
                {summary.status === "ended" ? (
                  <Link href={`/lectures/${lectureId}/recommendations`} className={styles.briefPrimary}>
                    {t("results.goRecs")}
                  </Link>
                ) : null}
                <Link href={`/courses/${summary.course_id}/autonomy`} className={styles.briefSecondary}>
                  {t("teaching.autonomy")}
                </Link>
              </div>
            </section>
            )}
          </>
        )}
      </main>
    </div>
  );
}
