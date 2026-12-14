"use client";

import { ArrowRight } from "lucide-react";
import Link from "next/link";

import { AppHeader } from "@/components/app-header";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { useI18n } from "@/lib/i18n";

import { lectureDate } from "@/features/professor/lecture-row";

import { useCourses } from "./use-courses";

export function CoursesScreen() {
  const { t, tn, locale } = useI18n();
  const { data, loading, error, reload } = useCourses();

  return (
    <div className="app-page">
      <AppHeader variant="professor" current="courses" />
      <main id="main" className="container-page py-8 sm:py-10">
        <div className="app-hero">
          <h1 className="text-[clamp(2rem,4.2vw,3.1rem)] leading-[1.08]">{t("courses.title")}</h1>
          <p className="mt-3 max-w-2xl text-lg leading-8 text-muted">{t("courses.lede")}</p>
        </div>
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
          ) : data.courses.length === 0 ? (
            <div className="p-4 text-center">
              <p className="font-semibold">{t("courses.empty")}</p>
              <p className="mt-1 text-sm text-muted">{t("lectures.emptyBody")}</p>
              <Link href="/professor" className="mt-3 inline-flex min-h-11 items-center font-semibold text-primary hover:underline">
                {t("lectures.newCourse")}
              </Link>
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
                    <tr key={course.id} className="border-b border-border/80 last:border-b-0">
                      <td className="py-3.5 pr-4">
                        <Link href={`/courses/${course.id}`} className="break-words font-semibold hover:underline">
                          {course.title}
                        </Link>
                        <span className="block text-sm text-muted sm:hidden">{tn("shell.count.lectures", own.length)}</span>
                      </td>
                      <td className="py-3.5 pr-4 text-sm max-sm:hidden">{tn("shell.count.lectures", own.length)}</td>
                      <td className="py-3.5 pr-4 text-sm text-muted max-md:hidden">
                        {last ? `${last.title}, ${lectureDate(last, locale)}` : t("courses.noLectures")}
                      </td>
                      <td className="py-2.5 text-right">
                        <Link
                          href={`/courses/${course.id}`}
                          aria-hidden
                          tabIndex={-1}
                          className="inline-grid size-11 place-items-center rounded-xl text-muted hover:bg-primary-soft/60 hover:text-foreground"
                        >
                          <ArrowRight aria-hidden className="size-4" />
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </section>
      </main>
    </div>
  );
}
