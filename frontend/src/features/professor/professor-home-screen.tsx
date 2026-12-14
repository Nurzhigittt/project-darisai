"use client";

import { ArrowRight, Plus, Radio, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";

import { AppHeader } from "@/components/app-header";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClasses } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { ErrorState } from "@/components/ui/error-state";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import {
  api,
  ApiError,
  type Course,
  type Lecture,
} from "@/lib/api/client";
import type { ProfessorSession } from "@/lib/auth/professor";
import { useProfessorSession } from "@/lib/hooks/use-professor-session";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

import { LectureResult, lectureDate, statusKey, statusTone } from "./lecture-row";

const selectClass =
  "min-h-12 w-full rounded-xl border border-control bg-surface px-4 text-base font-normal outline-none focus:border-primary focus:ring-2 focus:ring-primary/15";

export function ProfessorHomeScreen() {
  const { t, tn, locale } = useI18n();
  const router = useRouter();
  const { requireSession, handleUnauthorized } = useProfessorSession();
  const { push } = useToast();
  const [session, setSession] = useState<ProfessorSession | null>(null);
  const [courses, setCourses] = useState<Course[]>([]);
  const [lectures, setLectures] = useState<Lecture[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [courseTitle, setCourseTitle] = useState("");
  const [creatingCourse, setCreatingCourse] = useState(false);
  const [title, setTitle] = useState("");
  const [courseId, setCourseId] = useState("");
  const [language, setLanguage] = useState<"en" | "ru" | "kk">(locale);
  const [creating, setCreating] = useState(false);
  const [newLectureOpen, setNewLectureOpen] = useState(false);

  const load = useCallback(
    async (activeSession: ProfessorSession) => {
      setLoading(true);
      setError(false);
      try {
        const [courseList, lectureList] = await Promise.all([
          api.listCourses(activeSession.accessToken),
          api.listLectures(activeSession.accessToken),
        ]);
        setCourses(courseList);
        setLectures(lectureList);
        setCourseId((current) => current || courseList[0]?.id || "");
      } catch (caught) {
        if (handleUnauthorized(caught)) return;
        setError(true);
      } finally {
        setLoading(false);
      }
    },
    [handleUnauthorized],
  );

  useEffect(() => {
    const active = requireSession();
    if (!active) return;
    setSession(active);
    void load(active);
  }, [load, requireSession]);

  useEffect(() => {
    setLanguage(locale);
  }, [locale]);

  function handleApiError(caught: unknown) {
    if (handleUnauthorized(caught)) return;
    if (caught instanceof ApiError) {
      push({ title: t("errors.generic"), description: caught.message, tone: "error" });
    } else {
      push({ title: t("errors.network"), tone: "error" });
    }
  }

  async function createCourse(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session || courseTitle.trim().length < 2) return;
    setCreatingCourse(true);
    try {
      const course = await api.createCourse(session.accessToken, courseTitle.trim());
      setCourses((current) =>
        current.some((item) => item.id === course.id) ? current : [...current, course],
      );
      setCourseId(course.id);
      setCourseTitle("");
      push({ title: course.title, tone: "success" });
    } catch (caught) {
      handleApiError(caught);
    } finally {
      setCreatingCourse(false);
    }
  }

  async function createLecture(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session || !courseId || title.trim().length < 2) return;
    setCreating(true);
    try {
      const lecture = await api.createLecture(session.accessToken, {
        course_id: courseId,
        title: title.trim(),
        language,
      });
      router.push(`/p/${lecture.lecture_id}`);
    } catch (caught) {
      handleApiError(caught);
      setCreating(false);
    }
  }

  const liveLecture = useMemo(
    () => lectures.find((lecture) => lecture.status === "live" || lecture.status === "paused") ?? null,
    [lectures],
  );
  const lecturesByCourse = useMemo(() => {
    const counts = new Map<string, number>();
    for (const lecture of lectures) counts.set(lecture.course_id, (counts.get(lecture.course_id) ?? 0) + 1);
    return counts;
  }, [lectures]);

  const courseForm = (stacked: boolean) => (
    <form
      onSubmit={createCourse}
      className={cn("grid gap-3", !stacked && "sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end")}
    >
      <Input
        label={t("lectures.courseName")}
        value={courseTitle}
        onChange={(event) => setCourseTitle(event.target.value)}
        placeholder="Applied Physics"
        required
        minLength={2}
      />
      <Button type="submit" variant={courses.length === 0 ? "primary" : "secondary"} loading={creatingCourse} className="min-h-12">
        <Plus aria-hidden className="size-4" />
        {t("lectures.createCourse")}
      </Button>
    </form>
  );

  return (
    <div className="app-page">
      <AppHeader variant="professor" current="lectures" />
      <main id="main" className="container-page py-8 sm:py-10">
        <div className="app-hero flex flex-wrap items-end justify-between gap-5">
          <div className="min-w-0">
            <h1 className="text-[clamp(2rem,4.2vw,3.1rem)] leading-[1.08]">{t("lectures.title")}</h1>
            <p className="mt-3 max-w-2xl text-lg leading-8 text-muted">{t("lectures.lede")}</p>
          </div>
          {!loading && courses.length > 0 ? (
            <Button variant="secondary" onClick={() => setNewLectureOpen(true)}>
              <Plus aria-hidden className="size-4" />
              {t("prof.home.new")}
            </Button>
          ) : null}
        </div>

        {error ? (
          <div className="mt-7">
            <ErrorState
              title={t("errors.generic")}
              body={t("errors.network")}
              action={<Button onClick={() => session && void load(session)}>{t("common.retry")}</Button>}
            />
          </div>
        ) : loading ? (
          <div className="mt-7 grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
            <Skeleton className="h-72 w-full rounded-[26px]" />
            <Skeleton className="h-56 w-full rounded-[26px]" />
          </div>
        ) : courses.length === 0 ? (
          <section className="app-panel app-panel-rose mt-7 p-6 sm:p-8" aria-labelledby="first-steps">
            <h2 id="first-steps" className="text-2xl font-bold">{t("lectures.emptyTitle")}</h2>
            <p className="mt-2 max-w-2xl text-muted">{t("lectures.emptyBody")}</p>
            <ol className="mt-6 grid gap-4 md:grid-cols-3">
              {[1, 2, 3].map((step) => (
                <li key={step} className="flex gap-3 rounded-2xl border border-border bg-surface/80 p-4">
                  <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full bg-primary-soft text-sm font-bold text-primary-strong">
                    {step}
                  </span>
                  <div className="min-w-0">
                    <p className="font-semibold">{t(`lectures.step${step}.title`)}</p>
                    <p className="mt-1 text-sm leading-6 text-muted">{t(`lectures.step${step}.body`)}</p>
                  </div>
                </li>
              ))}
            </ol>
            <div className="mt-6 max-w-xl">{courseForm(false)}</div>
          </section>
        ) : (
          <>
            {liveLecture ? (
              <section className="app-panel app-panel-mint mt-7 flex flex-wrap items-center justify-between gap-5 p-6" aria-labelledby="live-now">
                <div className="min-w-0">
                  <p id="live-now" className="flex items-center gap-2 text-sm font-semibold text-good-ink">
                    <span aria-hidden className="size-2.5 rounded-full bg-good motion-safe:animate-pulse" />
                    {liveLecture.status === "paused" ? t("lecture.paused") : t("lectures.liveNow")}
                  </p>
                  <p className="mt-1.5 break-words text-xl font-bold">{liveLecture.title}</p>
                  <p className="mt-1 text-sm text-muted">
                    {liveLecture.course_title ?? ""} · {t("lectures.code", { code: liveLecture.join_code })}
                  </p>
                </div>
                <Link href={`/p/${liveLecture.lecture_id}`} className={buttonClasses({ size: "lg" })}>
                  <Radio aria-hidden className="size-4" />
                  {t("lectures.backToLive")}
                </Link>
              </section>
            ) : null}

            <div className="mt-7 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
              <section className="app-panel min-w-0 p-5 sm:p-7" aria-labelledby="recent-lectures">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 id="recent-lectures" className="text-xl font-bold">
                    {t("lectures.recent")} <span className="font-normal text-muted">{t("lectures.allCourses")}</span>
                  </h2>
                  <button
                    type="button"
                    onClick={() => session && void load(session)}
                    className="min-h-11 rounded-xl px-3 text-sm font-semibold text-primary hover:bg-primary-soft/60"
                  >
                    {t("status.refresh")}
                  </button>
                </div>
                {lectures.length === 0 ? (
                  <div className="mt-6 rounded-2xl border border-dashed border-control p-6 text-center">
                    <p className="font-semibold">{t("lectures.emptyTitle")}</p>
                    <p className="mt-1 text-sm text-muted">{t("lectures.step2.body")}</p>
                    <Button className="mt-4" onClick={() => setNewLectureOpen(true)}>
                      <Plus aria-hidden className="size-4" />
                      {t("prof.home.new")}
                    </Button>
                  </div>
                ) : (
                  <LectureTable lectures={lectures} />
                )}
              </section>

              <aside className="app-panel app-panel-mint min-w-0 p-5 sm:p-6" aria-labelledby="courses-aside">
                <div className="flex items-baseline justify-between gap-2">
                  <h2 id="courses-aside" className="text-xl font-bold">{t("lectures.courses")}</h2>
                  <Link href="/courses" className="min-h-11 content-center rounded-lg px-2 text-sm font-semibold text-primary hover:underline">
                    {t("lectures.seeCourses")}
                  </Link>
                </div>
                <ul className="mt-3 divide-y divide-border">
                  {courses.map((course) => (
                    <li key={course.id}>
                      <Link
                        href={`/courses/${course.id}`}
                        className="group flex min-h-14 items-center justify-between gap-3 rounded-xl py-2.5"
                      >
                        <span className="min-w-0">
                          <span className="block break-words font-semibold group-hover:underline">{course.title}</span>
                          <span className="block text-sm text-muted">
                            {tn("shell.count.lectures", lecturesByCourse.get(course.id) ?? 0)}
                          </span>
                        </span>
                        <ArrowRight aria-hidden className="size-4 shrink-0 text-muted" />
                      </Link>
                    </li>
                  ))}
                </ul>
                <div className="mt-4 border-t border-border pt-4">{courseForm(true)}</div>
              </aside>
            </div>
          </>
        )}

        <Dialog
          open={newLectureOpen}
          onClose={() => setNewLectureOpen(false)}
          title={t("prof.home.new")}
          closeLabel={t("common.close")}
        >
          <form onSubmit={createLecture} className="space-y-4 pb-5">
            <label className="block space-y-2 text-sm font-semibold">
              {t("prof.home.course")}
              <select value={courseId} onChange={(event) => setCourseId(event.target.value)} className={selectClass}>
                {courses.map((course) => (
                  <option key={course.id} value={course.id}>
                    {course.title}
                  </option>
                ))}
              </select>
            </label>
            <Input
              label={t("prof.home.lectureTitle")}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Bernoulli's principle"
              required
              minLength={2}
              maxLength={200}
            />
            <label className="block space-y-2 text-sm font-semibold">
              {t("prof.home.language")}
              <select
                value={language}
                onChange={(event) => setLanguage(event.target.value as "en" | "ru" | "kk")}
                className={selectClass}
              >
                <option value="en">English</option>
                <option value="ru">Русский</option>
                <option value="kk">Қазақша</option>
              </select>
            </label>
            <Button type="submit" size="lg" className="w-full" loading={creating}>
              {creating ? t("prof.home.creating") : t("prof.home.create")}
            </Button>
          </form>
        </Dialog>
      </main>
    </div>
  );
}

function LectureTable({ lectures }: { lectures: Lecture[] }) {
  const { t, locale } = useI18n();
  return (
    <div className="mt-4">
      <table className="w-full border-collapse text-left max-md:block">
        <thead className="max-md:sr-only">
          <tr className="border-b border-border text-sm text-muted">
            <th scope="col" className="py-2 pr-4 font-medium">{t("lectures.colLecture")}</th>
            <th scope="col" className="py-2 pr-4 font-medium">{t("lectures.colResult")}</th>
            <th scope="col" className="py-2 pr-4 font-medium">{t("lectures.colDate")}</th>
            <th scope="col" className="py-2 text-right font-medium">
              <span className="sr-only">{t("lectures.colAction")}</span>
            </th>
          </tr>
        </thead>
        <tbody className="max-md:grid max-md:gap-3">
          {lectures.map((lecture) => {
            const ended = lecture.status === "ended";
            const action = ended
              ? { href: `/summary/${lecture.lecture_id}`, label: t("lectures.openResults") }
              : lecture.status === "scheduled"
                ? { href: `/p/${lecture.lecture_id}`, label: t("lectures.prepare") }
                : { href: `/p/${lecture.lecture_id}`, label: t("lectures.open") };
            return (
              <tr
                key={lecture.lecture_id}
                className="border-b border-border/80 align-top last:border-b-0 max-md:grid max-md:gap-2 max-md:rounded-2xl max-md:border max-md:p-4 max-md:last:border-b"
              >
                <td className="py-3.5 pr-4 max-md:p-0">
                  <span className="block break-words font-semibold">{lecture.title}</span>
                  <span className="mt-0.5 flex flex-wrap items-center gap-2 text-sm text-muted">
                    {lecture.course_title ?? ""}
                    {!ended ? (
                      <Badge tone={statusTone(lecture.status)}>
                        {t(statusKey(lecture.status))}
                      </Badge>
                    ) : null}
                  </span>
                </td>
                <td className="py-3.5 pr-4 text-sm max-md:p-0">
                  <LectureResult lecture={lecture} />
                </td>
                <td className="whitespace-nowrap py-3.5 pr-4 text-sm text-muted max-md:p-0">
                  {lectureDate(lecture, locale)}
                </td>
                <td className="py-2.5 text-right max-md:p-0 max-md:text-left">
                  <div className="inline-flex items-center justify-end gap-1 whitespace-nowrap max-md:justify-start">
                    <Link
                      href={action.href}
                      className={buttonClasses({ variant: ended ? "secondary" : "quiet", size: "sm" })}
                    >
                      {action.label}
                    </Link>
                    <Link
                      href={`/settings/autonomy/${lecture.lecture_id}`}
                      aria-label={`${t("teaching.autonomy")}: ${lecture.title}`}
                      title={t("teaching.autonomy")}
                      className="inline-grid size-11 shrink-0 place-items-center rounded-xl text-muted hover:bg-primary-soft/60 hover:text-foreground"
                    >
                      <ShieldCheck aria-hidden className="size-[18px]" />
                    </Link>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
