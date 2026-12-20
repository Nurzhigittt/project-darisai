"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback } from "react";
import { QRCodeSVG } from "qrcode.react";

import { ErrorState } from "@/components/ui/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { DocumentTitle } from "@/components/document-title";
import { CodeTiles } from "@/components/ui/code-tiles";
import { api, type Lecture } from "@/lib/api/client";
import { SKIP_REQUEST, useApiResource, type RequestResult } from "@/lib/hooks/use-api-resource";
import { useProfessorSession } from "@/lib/hooks/use-professor-session";
import { useI18n } from "@/lib/i18n";

import styles from "./live.module.css";

export function PresentationScreen({ lectureId }: { lectureId: string }) {
  const { t } = useI18n();
  const router = useRouter();
  const { requireSession, handleUnauthorized } = useProfessorSession();
  const load = useCallback(async (): Promise<RequestResult<Lecture>> => {
    const session = requireSession();
    return session ? api.getLecture(session.accessToken, lectureId) : SKIP_REQUEST;
  }, [lectureId, requireSession]);
  const { data: lecture, loading, error } = useApiResource(load, {
    onSuccess: (result) => { if (result.status === "ended") router.replace(`/lectures/${lectureId}/results`); },
    handleError: handleUnauthorized,
  });

  if (loading) {
    return (
      <div data-theme="dark" className={`app-page grid min-h-dvh place-items-center ${styles.presentation}`}>
        <Skeleton className="h-80 w-[min(90vw,24rem)]" />
      </div>
    );
  }

  if (error || !lecture) {
    return (
      <div data-theme="dark" className={`app-page grid min-h-dvh place-items-center p-6 ${styles.presentation}`}>
        <ErrorState
          title={t("errors.generic")}
          body={t("errors.notFound")}
          action={
            <Link href={`/lectures/${lectureId}/live`} className="font-semibold text-primary underline">
              {t("summary.back")}
            </Link>
          }
        />
      </div>
    );
  }

  return (
    // The projector screen is dark whatever theme the app is in, and leaves that choice as it was.
    <div data-theme="dark" className={`app-page flex min-h-dvh flex-col ${styles.presentation}`}>
      <DocumentTitle text={t("meta.presentTitle", { title: lecture.title })} />
      <header className="app-header">
        <div className="container-page flex items-center">
          <Link
            href={`/lectures/${lectureId}/live`}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl px-3 text-sm font-semibold text-muted hover:bg-primary-soft/60 hover:text-foreground"
          >
            <ArrowLeft aria-hidden className="size-4" />
            {t("common.back")}
          </Link>
        </div>
      </header>
      <main id="main" className={styles.presentationMain}>
        <div className={styles.presentationHeading}>
          <h1>{lecture.title}</h1>
          {lecture.course_title ? <p className={styles.presentationSecondary}>{lecture.course_title}</p> : null}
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
          {/* The label stands above the code on its own line, so the two never fight for one baseline. */}
          <p className={`${styles.presentationSecondary} font-medium`}>{t("prof.live.code")}</p>
          <CodeTiles code={lecture.join_code} size="xl" className={styles.presentationCodeValue} />
          <p className={styles.presentationSecondary}>{t("prof.live.joinWays")}</p>
        </div>
      </main>
    </div>
  );
}
