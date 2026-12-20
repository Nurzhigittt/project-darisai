"use client";

import { ArrowRight, BookOpen, Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { AppHeader } from "@/components/app-header";
import { CoursesSectionTabs } from "@/components/shell/course-tabs";
import { PageHeader } from "@/components/shell/page-header";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { useI18n } from "@/lib/i18n";

import { lectureDate } from "@/features/professor/lecture-row";

import { NewCourseDialog } from "./new-course-dialog";
import { useCourses } from "./use-courses";

export function CoursesScreen() {
  const { t, tn, locale } = useI18n();
  const { data, loading, error, reload } = useCourses();
  const [newCourseOpen, setNewCourseOpen] = useState(false);
  const newCourse = (
    <Button onClick={() => setNewCourseOpen(true)}>
      <Plus aria-hidden className="size-4" />
      {t("lectures.newCourse")}
    </Button>
  );

  return (
    <div className="app-page">
      <AppHeader variant="professor" current="courses" />
      <main id="main" className="container-page py-7 sm:py-10">
        <PageHeader
          title={t("courses.title")}
          description={t("courses.lede")}
          actions={data && data.courses.length > 0 ? newCourse : null}
          tabs={<CoursesSectionTabs current="courses" />}
        />
        {data && !error && data.courses.length === 0 ? (
          <div className="mt-7">
            <EmptyState
              icon={<BookOpen aria-hidden className="size-6" />}
              title={t("courses.empty")}
              body={`${t("lectures.emptyBody")} ${t("lectures.step1.body")}`}
              action={newCourse}
            />
          </div>
        ) : (
          <section className="app-panel mt-7 min-w-0 p-5 sm:p-7" aria-labelledby="courses-list">
            <h2 id="courses-list" className="sr-only">{t("courses.title")}</h2>
            {error ? (
              <ErrorState
                title={t("errors.generic")}
                body={t("errors.network")}
                action={<Button onClick={() => void reload()}>{t("common.retry")}</Button>}
              />
            ) : loading || !data ? (
              <div className="space-y-3">
                <Skeleton className="h-16 w-full" />
                <Skeleton className="h-16 w-full" />
              </div>
            ) : (
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-border text-sm text-muted">
                    <th scope="col" className="py-2 pr-4 font-medium">{t("courses.colCourse")}</th>
                    <th scope="col" className="py-2 pr-4 font-medium max-sm:hidden">{t("courses.colLectures")}</th>
                    <th scope="col" className="py-2 pr-4 font-medium max-md:hidden">{t("courses.colLast")}</th>
                    <th scope="col" className="py-2"><span className="sr-only">{t("lectures.colAction")}</span></th>
                  </tr>
                </thead>
                <tbody>
                  {data.courses.map((course) => {
                    const own = data.lectures.filter((lecture) => lecture.course_id === course.id);
                    const last = own[0];
                    return (
                      // The title link stretches over the whole row, so every row is one target taller than 44 px.
                      <tr key={course.id} className="relative border-b border-border/80 transition-colors last:border-b-0 hover:bg-primary-soft/35">
                        <td className="py-3.5 pr-4">
                          <Link
                            href={`/courses/${course.id}`}
                            className="break-words font-semibold after:absolute after:inset-0 after:rounded-lg after:content-[''] focus-visible:outline-none focus-visible:after:outline focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-focus"
                          >
                            {course.title}
                          </Link>
                          <span className="block text-sm text-muted sm:hidden">{tn("shell.count.lectures", own.length)}</span>
                        </td>
                        <td className="py-3.5 pr-4 text-sm max-sm:hidden">{tn("shell.count.lectures", own.length)}</td>
                        <td className="py-3.5 pr-4 text-sm text-muted max-md:hidden">
                          {last ? `${last.title}, ${lectureDate(last, locale)}` : t("courses.noLectures")}
                        </td>
                        <td className="py-2.5 pr-2 text-right">
                          <span aria-hidden className="inline-grid size-11 place-items-center text-muted">
                            <ArrowRight className="size-4" />
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </section>
        )}
        <NewCourseDialog open={newCourseOpen} onClose={() => setNewCourseOpen(false)} />
      </main>
    </div>
  );
}
