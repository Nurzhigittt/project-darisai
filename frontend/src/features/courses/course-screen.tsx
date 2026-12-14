"use client";

import Link from "next/link";

import { AppHeader } from "@/components/app-header";
import { Breadcrumbs } from "@/components/shell/breadcrumbs";
import { CourseTabs } from "@/components/shell/course-tabs";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClasses } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { useI18n } from "@/lib/i18n";

import { LectureResult, lectureDate, statusKey, statusTone } from "@/features/professor/lecture-row";

import { useCourses } from "./use-courses";

export function CourseScreen({ courseId }: { courseId: string }) {
  const { t, tn, locale } = useI18n();
  const { data, loading, error, reload } = useCourses();
  const course = data?.courses.find((item) => item.id === courseId) ?? null;
  const lectures = data?.lectures.filter((lecture) => lecture.course_id === courseId) ?? [];

  return (
    <div className="app-page">
      <AppHeader variant="professor" current="courses" />
      <main id="main" className="container-page py-8 sm:py-10">
        <Breadcrumbs items={[{ label: t("courses.title"), href: "/courses" }, { label: course?.title ?? "…" }]} />
        {error ? (
          <div className="mt-6">
            <ErrorState
              title={t("errors.generic")}
              body={t("errors.network")}
              action={<Button onClick={() => void reload()}>{t("common.retry")}</Button>}
            />
          </div>
        ) : loading || !data ? (
          <div className="mt-6 space-y-3">
            <Skeleton className="h-12 w-2/3" />
            <Skeleton className="h-56 w-full rounded-[26px]" />
          </div>
        ) : !course ? (
          <div className="mt-6">
            <ErrorState
              title={t("courses.notFound")}
              body={t("courses.lede")}
              action={<Link href="/courses" className={buttonClasses({ variant: "secondary" })}>{t("courses.title")}</Link>}
            />
          </div>
        ) : (
          <>
            <h1 className="mt-3 break-words text-[clamp(1.9rem,3.8vw,2.8rem)] font-bold leading-[1.1] tracking-[-0.04em]">
              {course.title}
            </h1>
            <p className="mt-2 text-muted">{tn("shell.count.lectures", lectures.length)}</p>
            <div className="mt-5 border-b border-border">
              <CourseTabs courseId={courseId} current="lectures" />
            </div>
            <section className="app-panel mt-6 min-w-0 p-5 sm:p-7" aria-label={t("course.tabs.lectures")}>
              {lectures.length === 0 ? (
                <p className="p-4 text-center text-muted">{t("courses.noLectures")}</p>
              ) : (
                <ul className="divide-y divide-border">
                  {lectures.map((lecture) => (
                    <li key={lecture.lecture_id} className="flex flex-wrap items-center justify-between gap-3 py-3.5">
                      <div className="min-w-0">
                        <p className="flex flex-wrap items-center gap-2 break-words font-semibold">
                          {lecture.title}
                          {lecture.status !== "ended" ? <Badge tone={statusTone(lecture.status)}>{t(statusKey(lecture.status))}</Badge> : null}
                        </p>
                        <p className="mt-0.5 text-sm">
                          <span className="text-muted">{lectureDate(lecture, locale)} · </span>
                          <LectureResult lecture={lecture} />
                        </p>
                      </div>
                      <Link
                        href={lecture.status === "ended" ? `/summary/${lecture.lecture_id}` : `/p/${lecture.lecture_id}`}
                        className={buttonClasses({ variant: "secondary", size: "sm" })}
                      >
                        {lecture.status === "ended" ? t("lectures.openResults") : t("lectures.open")}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  );
}
