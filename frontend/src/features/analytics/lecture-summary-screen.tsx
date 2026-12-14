"use client";

import { Info, Sparkles } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback } from "react";

import { AppHeader } from "@/components/app-header";
import { Breadcrumbs } from "@/components/shell/breadcrumbs";
import { LectureTabs } from "@/components/shell/lecture-tabs";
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

export function LectureSummaryScreen({ lectureId }: { lectureId: string }) {
  const { t, tn } = useI18n();
  const router = useRouter();
  const { requireSession, handleUnauthorized } = useProfessorSession();
  const load = useCallback(async (): Promise<RequestResult<Summary>> => {
    const session = requireSession();
    return session ? api.getSummary(session.accessToken, lectureId) : SKIP_REQUEST;
  }, [lectureId, requireSession]);
  const { data: summary, loading, error } = useApiResource(load, { handleError: handleUnauthorized });

  const minutes = summary ? t("shell.minutes", { count: Math.max(1, Math.round(summary.duration_ms / 60_000)) }) : "";
  const tooFew =
    summary?.peak_active_participants != null && summary.peak_active_participants < MIN_CONNECTED;
  const moments = summary?.clarification_moments ?? [];

  return (
    <div className="app-page min-h-dvh">
      <AppHeader variant="professor" current="lectures" />
      <main id="main" className={`container-page ${styles.main}`}>
        <Breadcrumbs
          items={[
            { label: t("shell.nav.lectures"), href: "/professor" },
            { label: summary?.title ?? "…", href: `/p/${lectureId}` },
            { label: t("shell.tabs.results") },
          ]}
        />

        {loading ? (
          <div className="mt-6 space-y-4">
            <Skeleton className="h-12 w-2/3" />
            <Skeleton className="h-36 w-full rounded-[28px]" />
            <Skeleton className="h-64 w-full rounded-[26px]" />
          </div>
        ) : error || !summary ? (
          <div className="mt-8">
            <ErrorState
              title={t("errors.generic")}
              body={t("errors.notFound")}
              action={<Button onClick={() => router.refresh()}>{t("common.retry")}</Button>}
            />
          </div>
        ) : (
          <>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <h1 className={styles.title}>{summary.title}</h1>
              {summary.status !== "ended" ? <Badge tone="positive">{t("student.live")}</Badge> : null}
            </div>
            <LectureTabs lectureId={lectureId} current="results" status={summary.status} className="mt-4 border-b border-border" />

            <section className={`app-hero ${styles.lead}`} aria-labelledby="results-lead">
              <p id="results-lead" className={styles.leadSentence}>
                {t("results.lead", { signals: tn("shell.count.signals", summary.accepted_signals), minutes })}{" "}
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
              <h2 id="moments-title" className="text-xl font-bold">{t("summary.moments")}</h2>
              {tooFew ? (
                <p className="mt-3 max-w-3xl leading-7 text-muted">{t("results.fewBody")}</p>
              ) : moments.length === 0 ? (
                <p className="mt-3 max-w-3xl leading-7 text-muted">{t("results.noMoments")}</p>
              ) : (
                <ul className="mt-4 divide-y divide-border">
                  {moments.map((moment) => (
                    <li key={moment.cluster_id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
                      <span className="app-moment-pill tabular-nums">
                        {formatOffset(moment.start_ms)}–{moment.end_ms ? formatOffset(moment.end_ms) : t("student.live")}
                      </span>
                      <span className="text-sm text-muted">
                        {t("results.momentLine", {
                          unique: moment.unique_tokens,
                          peak: Math.round(moment.peak_intensity * 100),
                        })}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className={`app-panel mt-6 ${styles.section}`} aria-labelledby="chart-title">
              <h2 id="chart-title" className="text-xl font-bold">{t("results.chartTitle")}</h2>
              {summary.timeline.length === 0 ? (
                <p className="mt-3 text-muted">{t("summary.noBuckets")}</p>
              ) : (
                <div className="mt-4">
                  <SignalsChart summary={summary} />
                </div>
              )}
              <p className="mt-4 flex items-start gap-2 text-xs leading-5 text-muted">
                <Info aria-hidden className="mt-0.5 size-4 shrink-0" />
                <span>
                  {t("summary.note")} {t("results.chartNote")}
                </span>
              </p>
            </section>

            <section className={styles.brief} aria-labelledby="next-class">
              <div className={styles.briefIcon}>
                <Sparkles aria-hidden className="size-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h2 id="next-class" className="text-xl font-bold">{t("results.nextTitle")}</h2>
                <p className="mt-1.5 max-w-2xl text-sm leading-6">{t("results.nextBody")}</p>
              </div>
              <div className={styles.briefActions}>
                {summary.status === "ended" ? (
                  <Link href={`/brief/${lectureId}`} className={styles.briefPrimary}>
                    {t("results.goRecs")}
                  </Link>
                ) : null}
                <Link href={`/settings/autonomy/${lectureId}`} className={styles.briefSecondary}>
                  {t("teaching.autonomy")}
                </Link>
              </div>
            </section>
          </>
        )}
      </main>
    </div>
  );
}
