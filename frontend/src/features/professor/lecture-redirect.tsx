"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { AppHeader } from "@/components/app-header";
import { buttonClasses } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api/client";
import { useProfessorSession } from "@/lib/hooks/use-professor-session";
import { useI18n } from "@/lib/i18n";

/** A link to a lecture names no tab: it opens the results once the lecture has ended, the live view before that. */
export function LectureRedirect({ lectureId }: { lectureId: string }) {
  const { t } = useI18n();
  const router = useRouter();
  const { requireSession, handleUnauthorized } = useProfessorSession();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const session = requireSession();
    if (!session) return;
    const controller = new AbortController();
    api.getLecture(session.accessToken, lectureId, controller.signal)
      .then((lecture) => router.replace(`/lectures/${lectureId}/${lecture.status === "ended" ? "results" : "live"}`))
      .catch((caught: unknown) => {
        if (controller.signal.aborted || handleUnauthorized(caught)) return;
        setFailed(true);
      });
    return () => controller.abort();
  }, [lectureId, requireSession, handleUnauthorized, router]);

  return (
    <div className="app-page">
      <AppHeader variant="professor" current="lectures" />
      <main id="main" className="container-page py-7 sm:py-10">
        {failed ? (
          <ErrorState
            headingLevel={1}
            title={t("prof.live.notFoundTitle")}
            body={t("errors.notFound")}
            action={<Link href="/lectures" className={buttonClasses()}>{t("prof.live.backToLectures")}</Link>}
          />
        ) : (
          <Skeleton className="h-56 w-full rounded-[20px]" />
        )}
      </main>
    </div>
  );
}
