"use client";

import { ArrowLeft, Expand, LockKeyhole, Moon, Sun } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback } from "react";
import { QRCodeSVG } from "qrcode.react";

import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { DocumentTitle } from "@/components/document-title";
import { JoinCode } from "@/components/ui/join-code";
import { api, type Lecture } from "@/lib/api/client";
import { SKIP_REQUEST, useApiResource, type RequestResult } from "@/lib/hooks/use-api-resource";
import { useProfessorSession } from "@/lib/hooks/use-professor-session";
import { useI18n } from "@/lib/i18n";
import { useTheme } from "@/lib/theme";

import styles from "./live.module.css";

/** The address a student types by hand: the site, without the scheme. */
function joinHost(joinUrl: string): string {
  try {
    return new URL(joinUrl).host;
  } catch {
    return joinUrl;
  }
}

export function PresentationScreen({ lectureId }: { lectureId: string }) {
  const { t } = useI18n();
  const { theme, toggleTheme } = useTheme();
  const router = useRouter();
  const { requireSession, handleUnauthorized } = useProfessorSession();
  const load = useCallback(async (): Promise<RequestResult<Lecture>> => {
    const session = requireSession();
    return session ? api.getLecture(session.accessToken, lectureId) : SKIP_REQUEST;
  }, [lectureId, requireSession]);
  const { data: lecture, loading, error } = useApiResource(load, {
    onSuccess: (result) => { if (result.status === "ended") router.replace(`/summary/${lectureId}`); },
    handleError: handleUnauthorized,
  });

  async function fullscreen() {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
      return;
    }
    await document.documentElement.requestFullscreen?.();
  }

  if (loading) {
    return (
      <div className={`app-page grid min-h-dvh place-items-center ${styles.presentation}`}>
        <Skeleton className="h-80 w-[min(90vw,24rem)]" />
      </div>
    );
  }

  if (error || !lecture) {
    return (
      <div className="app-page grid min-h-dvh place-items-center p-6">
        <ErrorState
          title={t("errors.generic")}
          body={t("errors.notFound")}
          action={
            <Link href={`/p/${lectureId}`} className="font-semibold text-primary underline">
              {t("summary.back")}
            </Link>
          }
        />
      </div>
    );
  }

  return (
    // The screen follows the app theme: light holds up in a lit hall, dark in a dimmed one; the switch is here for the room.
    <div className={`app-page flex min-h-dvh flex-col ${styles.presentation}`}>
      <DocumentTitle text={t("meta.presentTitle", { title: lecture.title })} />
      <header className="app-header">
        <div className="container-page flex items-center justify-between gap-3">
          <Link
            href={`/p/${lectureId}`}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl px-3 text-sm font-semibold text-muted hover:bg-primary-soft/60 hover:text-foreground"
          >
            <ArrowLeft aria-hidden className="size-4" />
            {t("common.back")}
          </Link>
          <div className="flex flex-wrap items-center justify-end gap-2">
            {/* On a phone the two controls are icons, so the bar stays one row; their names stay for screen readers. */}
            <Button variant="secondary" size="sm" onClick={toggleTheme} className="max-sm:size-11 max-sm:px-0">
              {theme === "dark" ? <Sun aria-hidden className="size-4" /> : <Moon aria-hidden className="size-4" />}
              <span className="max-sm:sr-only">{t(theme === "dark" ? "prof.live.lightScreen" : "prof.live.darkScreen")}</span>
            </Button>
            <Button variant="secondary" size="sm" onClick={() => void fullscreen()} className="max-sm:size-11 max-sm:px-0">
              <Expand aria-hidden className="size-4" />
              <span className="max-sm:sr-only">{t("prof.live.fullscreen")}</span>
            </Button>
          </div>
        </div>
      </header>
      <main
        id="main"
        className={styles.presentationMain}
      >
        <div className={styles.presentationHeading}>
          <h1>
            {lecture.title}
          </h1>
          {lecture.course_title ? (
            <p className="mt-3 text-[clamp(1.25rem,2vw,1.75rem)] text-foreground/80">{lecture.course_title}</p>
          ) : null}
        </div>
        <div className={styles.presentationQr}>
          <QRCodeSVG
            value={lecture.join_url}
            size={340}
            level="M"
            bgColor="#FFFFFF"
            fgColor="#122C34"
            marginSize={2}
            aria-label={t("prof.live.qrLabel", { title: lecture.title })}
            role="img"
          />
        </div>
        <div className={styles.presentationCode}>
          {/* The label sits on the code's baseline and wraps above it only when the row is too narrow. */}
          <p className="flex flex-wrap items-baseline gap-x-5 gap-y-1 font-display font-semibold">
            <span className="text-[clamp(1.25rem,2vw,1.75rem)] font-medium text-foreground/80">{t("prof.live.code")}</span>
            <span className={styles.presentationCodeValue}><JoinCode code={lecture.join_code} /></span>
          </p>
          <p className="mt-3 max-w-xl text-[clamp(1.25rem,2vw,1.875rem)] font-semibold leading-snug text-foreground" data-testid="join-host">
            {t("prof.live.openSite", { host: joinHost(lecture.join_url) })}
          </p>
          <p className="mt-2 max-w-xl text-[clamp(1.125rem,1.6vw,1.5rem)] leading-relaxed text-foreground/90">
            {/* How to join; the line below says, once, that no account is made. */}
            {t("prof.live.joinWays")}
          </p>
        </div>
        <p className={`inline-flex items-center gap-3 text-[clamp(1rem,1.3vw,1.25rem)] text-foreground/80 ${styles.presentationPrivacy}`}>
          <LockKeyhole aria-hidden className="size-5 shrink-0" />
          {t("join.anonymous")}
        </p>
      </main>
    </div>
  );
}
