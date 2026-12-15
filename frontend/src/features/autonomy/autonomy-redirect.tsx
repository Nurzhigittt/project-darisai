"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { AppHeader } from "@/components/app-header";
import { buttonClasses } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { api } from "@/lib/api/client";
import { useProfessorSession } from "@/lib/hooks/use-professor-session";
import { useI18n } from "@/lib/i18n";

/**
 * AI permissions belong to a course. Old links and bookmarks name a lecture, so this
 * reads the lecture's course and replaces the URL with the course page.
 */
export function AutonomyRedirect({ lectureId }: { lectureId: string }) {
  const { t } = useI18n();
  const router = useRouter();
  const { requireSession, handleUnauthorized } = useProfessorSession();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const session = requireSession();
    if (!session) return;
    const controller = new AbortController();
    api.getLecture(session.accessToken, lectureId, controller.signal)
      .then((lecture) => router.replace(`/courses/${lecture.course_id}/autonomy`))
      .catch((caught: unknown) => {
        if (controller.signal.aborted || handleUnauthorized(caught)) return;
        setFailed(true);
      });
    return () => controller.abort();
  }, [lectureId, requireSession, handleUnauthorized, router]);

  return (
    <div className="app-page">
      <AppHeader variant="professor" current="courses" />
      <main id="main" className="container-page py-7 sm:py-10">
        {failed ? (
          <ErrorState
            headingLevel={1}
            title={t("autonomy.errorTitle")}
            body={t("autonomy.notFound")}
            action={<Link href="/courses" className={buttonClasses({ variant: "secondary" })}>{t("courses.title")}</Link>}
          />
        ) : (
          <p role="status" className="text-muted">{t("autonomy.redirecting")}</p>
        )}
      </main>
    </div>
  );
}
