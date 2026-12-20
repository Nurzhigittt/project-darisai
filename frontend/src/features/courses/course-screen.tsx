"use client";

import { CalendarPlus, Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { AppHeader } from "@/components/app-header";
import { Breadcrumbs } from "@/components/shell/breadcrumbs";
import { CourseTabs } from "@/components/shell/course-tabs";
import { PageHeader } from "@/components/shell/page-header";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClasses } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { RowMenu } from "@/components/ui/row-menu";
import { Skeleton } from "@/components/ui/skeleton";
import type { Lecture } from "@/lib/api/client";
import { useI18n } from "@/lib/i18n";

import { DeleteLectureDialog } from "@/features/professor/delete-lecture-dialog";
import { LectureResult, lectureDate, statusKey, statusTone } from "@/features/professor/lecture-row";
import { NewLectureDialog } from "@/features/professor/new-lecture-dialog";

import { useCourses } from "./use-courses";

export function CourseScreen({ courseId }: { courseId: string }) {
  const { t, tn, locale } = useI18n();
  const { data, loading, error, reload } = useCourses();
  const course = data?.courses.find((item) => item.id === courseId) ?? null;
  const lectures = data?.lectures.filter((lecture) => lecture.course_id === courseId) ?? [];
  const [newLectureOpen, setNewLectureOpen] = useState(false);
  const [deleting, setDeleting] = useState<Lecture | null>(null);
  const newLecture = (
    <Button onClick={() => setNewLectureOpen(true)}>
      <Plus aria-hidden className="size-4" />
      {t("prof.home.new")}
    </Button>
  );

  return (
    <div className="app-page">
      <AppHeader variant="professor" current="courses" />
      <main id="main" className="container-page py-7 sm:py-10">
        {error || loading || !course ? <Breadcrumbs items={[{ label: t("courses.title"), href: "/courses" }, { label: course?.title ?? "…" }]} /> : null}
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
            <Skeleton className="h-56 w-full rounded-[20px]" />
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
            <PageHeader
              crumbs={[{ label: t("courses.title"), href: "/courses" }, { label: course.title }]}
              title={course.title}
              actions={lectures.length > 0 ? newLecture : null}
              tabs={<CourseTabs courseId={courseId} current="lectures" />}
            />
            <p className="mt-4 text-base text-muted">{tn("shell.count.lectures", lectures.length)}</p>
            {lectures.length === 0 ? (
              <div className="mt-6">
                <EmptyState
                  icon={<CalendarPlus aria-hidden className="size-6" />}
                  title={t("courses.noLectures")}
                  body={`${t("lectures.step2.body")} ${t("lectures.step3.body")}`}
                  action={newLecture}
                />
              </div>
            ) : (
              <section className="app-panel mt-6 min-w-0 p-5 sm:p-7" aria-label={t("course.tabs.lectures")}>
                <ul className="divide-y divide-border">
                  {lectures.map((lecture) => (
                    <li key={lecture.lecture_id} className="flex flex-wrap items-center justify-between gap-3 py-3.5">
                      <div className="min-w-0">
                        <p className="flex flex-wrap items-center gap-2 break-words font-semibold">
                          {lecture.title}
                          {lecture.status !== "ended" ? <Badge tone={statusTone(lecture.status)}>{t(statusKey(lecture.status))}</Badge> : null}
                        </p>
                        <p className="mt-0.5 text-sm">
                          <span className="text-muted">{lectureDate(lecture, locale, { time: true })} · </span>
                          <LectureResult lecture={lecture} />
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5">
                      <Link
                        href={lecture.status === "ended" ? `/lectures/${lecture.lecture_id}/results` : `/lectures/${lecture.lecture_id}/live`}
                        className={buttonClasses({ variant: "secondary", size: "sm" })}
                      >
                        {lecture.status === "ended" ? t("lectures.openResults") : t("lectures.open")}
                      </Link>
                      {lecture.status === "ended" ? (
                        <RowMenu
                          label={t("lectures.more", { title: lecture.title })}
                          items={[{ label: t("lectures.delete"), tone: "danger", onSelect: () => setDeleting(lecture) }]}
                        />
                      ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <DeleteLectureDialog lecture={deleting} onClose={() => setDeleting(null)} onDeleted={() => void reload()} />
            <NewLectureDialog
              open={newLectureOpen}
              onClose={() => setNewLectureOpen(false)}
              courses={data.courses}
              courseId={courseId}
              lectures={lectures}
            />
          </>
        )}
      </main>
    </div>
  );
}
