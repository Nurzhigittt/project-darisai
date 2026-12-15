"use client";

import { FolderOpen, RefreshCw, Wifi, WifiOff } from "lucide-react";
import Link from "next/link";

import { AppHeader } from "@/components/app-header";
import { DocumentTitle } from "@/components/document-title";
import { buttonClasses } from "@/components/ui/button";
import { useOnlineStatus } from "@/lib/hooks/use-online-status";
import { useI18n } from "@/lib/i18n";

export function OfflineContent() {
  const { t } = useI18n();
  // Someone can land here, or stay here, after the connection returns; say so instead of "offline".
  const online = useOnlineStatus({ assumeOffline: true });
  const StateIcon = online ? Wifi : WifiOff;
  return (
    // The minimal header (logo, language, theme) works without a connection, like the rest of this page.
    <div className="app-page flex min-h-dvh flex-col">
      <AppHeader variant="minimal" />
      <main id="main" className="grid flex-1 place-items-center px-4 py-10 sm:px-6">
      {online ? <DocumentTitle titleKey="pwa.backOnline" /> : null}
      <div className="app-hero w-full max-w-xl text-center">
        <h1 className="type-page-title inline-flex items-center justify-center gap-3">
          <StateIcon aria-hidden className="size-[0.8em] shrink-0 text-primary" />
          {online ? t("pwa.backOnline") : t("pwa.offline")}
        </h1>
        <p className="mt-3 leading-7 text-muted">{online ? t("pwa.backOnlineBody") : t("pwa.offlineBody")}</p>
        <div className="mt-7 flex flex-wrap justify-center gap-3">
          {/* Saved materials live on this device, so they are the one thing worth opening offline. */}
          <Link href="/materials" className={buttonClasses({ size: "lg" })}>
            <FolderOpen aria-hidden className="size-4" />
            {t("pwa.openMaterials")}
          </Link>
          <button type="button" onClick={() => window.location.reload()} className={buttonClasses({ variant: "secondary", size: "lg" })}>
            <RefreshCw aria-hidden className="size-4" />
            {online ? t("pwa.reload") : t("common.retry")}
          </button>
        </div>
      </div>
      </main>
    </div>
  );
}
