"use client";

import { CircleDot, Database, FileCog, MemoryStick, Radio, RefreshCw, Waypoints, type LucideIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { api, type Status } from "@/lib/api/client";
import { useApiResource } from "@/lib/hooks/use-api-resource";
import { useI18n } from "@/lib/i18n";
import { formatTime } from "@/lib/format-date";

import { limitLabel, limitValue } from "./format-limit";

const tone = {
  ok: "positive",
  degraded: "attention",
  unavailable: "danger",
} as const;

const componentTone = {
  available: "positive",
  degraded: "attention",
  unavailable: "danger",
} as const;

const loadStatus = (): Promise<Status> => api.getStatus();

/** One icon per service the API reports, so the cards can be told apart at a glance. */
const COMPONENT_ICONS: Record<string, LucideIcon> = {
  PostgreSQL: Database,
  Redis: MemoryStick,
  "WebSocket gateway": Radio,
  "Axiom embedding": Waypoints,
  "Materials worker": FileCog,
};

function ComponentIcon({ name }: { name: string }) {
  const Icon = COMPONENT_ICONS[name] ?? CircleDot;
  return <Icon aria-hidden className="size-[18px] shrink-0 text-muted" />;
}

export function StatusScreen() {
  const { locale, t } = useI18n();
  const [checkedAt, setCheckedAt] = useState<Date | null>(null);
  const { data: status, loading, error, reload } = useApiResource(loadStatus, {
    onSuccess: () => setCheckedAt(new Date()),
  });

  useEffect(() => {
    const timer = window.setInterval(() => void reload(), 15_000);
    return () => window.clearInterval(timer);
  }, [reload]);

  const overallLabel =
    status?.status === "ok"
      ? t("status.ok")
      : status?.status === "degraded"
        ? t("status.degraded")
        : t("status.down");

  return (
    <div className="app-page">
      <SiteHeader />
      <main id="main" className="container-page py-8 sm:py-12">
        <div className="app-hero flex flex-wrap items-end justify-between gap-6">
          <div className="min-w-0">
            <h1 className="type-page-title">
              {t("status.title")}
            </h1>
            <p className="mt-3 max-w-2xl text-lg leading-8 text-muted">{t("status.intro")}</p>
          </div>
          <Button variant="secondary" onClick={() => void reload()} loading={loading}>
            <RefreshCw aria-hidden className="size-4" />
            {t("status.refresh")}
          </Button>
        </div>

        {loading && !status ? (
          <div className="mt-10 grid gap-4 md:grid-cols-3">
            <Skeleton className="h-64" />
            <Skeleton className="h-64" />
            <Skeleton className="h-64" />
          </div>
        ) : error || !status ? (
          <div className="mt-10">
            <ErrorState
              title={t("status.unavailable")}
              body={t("errors.network")}
              action={<Button onClick={() => void reload()}>{t("common.retry")}</Button>}
            />
          </div>
        ) : (
          <>
            <div className="app-panel app-panel-mint mt-8 flex flex-wrap items-center justify-between gap-4 p-6">
              <h2 className="text-xl font-medium">{overallLabel}</h2>
              <div className="flex flex-wrap items-center gap-3">
                <Badge tone={tone[status.status]}>{t(`status.badge.${status.status}`)}</Badge>
                <span className="text-xs text-muted">
                  {checkedAt
                    ? t("status.updated", { time: formatTime(checkedAt, locale) })
                    : ""}
                </span>
              </div>
            </div>

            {/* One row per component: name, what the probe said, latency in one right-hand column. */}
            <ul className="app-panel mt-4 divide-y divide-border px-6">
              {status.components.map((component) => (
                <li
                  key={component.name}
                  className="grid min-w-0 gap-x-6 gap-y-1 py-4 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_minmax(6rem,auto)_6.5rem] sm:items-center"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <ComponentIcon name={component.name} />
                    <h2 className="min-w-0 break-words text-base font-medium">{component.name}</h2>
                  </div>
                  <p className="min-w-0 break-words text-sm leading-6 text-muted">
                    {component.detail ?? t("status.probe")}
                  </p>
                  {typeof component.latency_ms === "number" ? (
                    <p className="text-sm tabular-nums sm:text-right">
                      {component.latency_ms.toFixed(1)}
                      <span className="ml-1 text-muted">ms</span>
                    </p>
                  ) : (
                    <p className="text-sm text-muted sm:text-right">{t("status.noLatency")}</p>
                  )}
                  <div className="sm:justify-self-end">
                    <Badge tone={componentTone[component.status]}>
                      {t(`status.badge.${component.status}`)}
                    </Badge>
                  </div>
                </li>
              ))}
            </ul>

            {/* Counters read as labelled values on one line each, not as a row of stat tiles. */}
            <dl className="app-panel mt-4 grid gap-x-8 gap-y-1 px-6 py-4 sm:grid-cols-3">
              {([
                ["status.connections", status.websocket_connections],
                ["status.signals", status.accepted_signals_total],
                ["status.rejected", status.rejected_signals_total]
              ] as const).map(([key, value]) => (
                <div key={key} className="flex min-w-0 items-baseline justify-between gap-3 py-2">
                  <dt className="min-w-0 break-words text-sm leading-5 text-muted">{t(key)}</dt>
                  <dd className="text-lg font-medium tabular-nums">{value}</dd>
                </div>
              ))}
            </dl>

            <section className="app-panel mt-8 p-6 sm:p-8">
              <h2 className="text-xl font-medium">{t("status.limits")}</h2>
              <dl className="mt-6 grid gap-x-7 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
                {Object.entries(status.limits ?? {}).map(([key, value]) => (
                  <div key={key} className="flex items-baseline justify-between gap-3 border-b border-border/70 pb-2">
                    <dt className="min-w-0 break-words text-sm leading-5 text-muted">{limitLabel(key, t)}</dt>
                    <dd className="min-w-0 max-w-[55%] text-right text-sm font-semibold leading-5 tabular-nums">{limitValue(key, value, t, locale)}</dd>
                  </div>
                ))}
              </dl>
              <p className="mt-4 text-xs text-muted">{t("status.processNote")}</p>
            </section>
          </>
        )}
      </main>
      <SiteFooter />
    </div>
  );
}
