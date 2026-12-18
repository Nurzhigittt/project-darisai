"use client";

import { ArrowRight, Pause, Plus, Radio, Search, Users } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";

import { AppHeader } from "@/components/app-header";
import { PageHeader } from "@/components/shell/page-header";
import { SessionGuide } from "@/components/shell/session-guide";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClasses } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { RowMenu } from "@/components/ui/row-menu";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import { GroupChip } from "@/features/groups/group-chip";
import {
  api,
  ApiError,
  type Course,
  type Group,
  type Lecture,
} from "@/lib/api/client";
import type { ProfessorSession } from "@/lib/auth/professor";
import { useProfessorSession } from "@/lib/hooks/use-professor-session";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

import { DeleteLectureDialog } from "./delete-lecture-dialog";
import { LectureResult, lectureDate, statusKey, statusTone } from "./lecture-row";
import { NewLectureDialog } from "./new-lecture-dialog";

/** The home page lists the latest lectures; the rest wait behind one button, so the page stays short. */
const RECENT_LIMIT = 8;
/** Search and the course filter appear once the list is long enough to need them. */
const FILTER_FROM = 6;


export function ProfessorHomeScreen() {
  const { t, tn } = useI18n();
  const { requireSession, handleUnauthorized } = useProfessorSession();
  const { push } = useToast();
  const [session, setSession] = useState<ProfessorSession | null>(null);
  const [courses, setCourses] = useState<Course[]>([]);
  const [lectures, setLectures] = useState<Lecture[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [courseTitle, setCourseTitle] = useState("");
  const [creatingCourse, setCreatingCourse] = useState(false);
  const [courseId, setCourseId] = useState("");
  const [showAllLectures, setShowAllLectures] = useState(false);
  const [courseTitleError, setCourseTitleError] = useState<string | null>(null);
  const [newLectureOpen, setNewLectureOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [courseFilter, setCourseFilter] = useState("");
  const [deleting, setDeleting] = useState<Lecture | null>(null);
  const [groups, setGroups] = useState<Group[]>([]);
  const [groupFilter, setGroupFilter] = useState("");
  const [groupLabel, setGroupLabel] = useState("");
  const [groupLabelError, setGroupLabelError] = useState<string | null>(null);
  const [creatingGroup, setCreatingGroup] = useState(false);

  const load = useCallback(
    async (activeSession: ProfessorSession) => {
      setLoading(true);
      setError(false);
      try {
        const [courseList, lectureList, groupList] = await Promise.all([
          api.listCourses(activeSession.accessToken),
          api.listLectures(activeSession.accessToken),
          // Groups only add to the page: the lectures still show if this one list fails.
          api.listGroups(activeSession.accessToken).catch((caught: unknown) => {
            if (caught instanceof ApiError && caught.status === 401) throw caught;
            return [] as Group[];
          }),
        ]);
        setCourses(courseList);
        setLectures(lectureList);
        setGroups(groupList);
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

  function handleApiError(caught: unknown) {
    if (handleUnauthorized(caught)) return;
    if (caught instanceof ApiError) {
      push({ title: t("errors.generic"), tone: "error" });
    } else {
      push({ title: t("errors.network"), tone: "error" });
    }
  }

  async function createCourse(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session) return;
    if (courseTitle.trim().length < 2) {
      setCourseTitleError(t("form.minTwo"));
      return;
    }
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

  async function createGroup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session) return;
    const label = groupLabel.split(/\s+/).filter(Boolean).join(" ");
    if (!label) {
      setGroupLabelError(t("groups.labelRequired"));
      return;
    }
    setCreatingGroup(true);
    try {
      const group = await api.createGroup(session.accessToken, label);
      addGroup(group);
      setGroupLabel("");
      push({ title: t("groups.created", { label: group.label }), tone: "success" });
    } catch (caught) {
      handleApiError(caught);
    } finally {
      setCreatingGroup(false);
    }
  }

  function addGroup(group: Group) {
    setGroups((current) => (current.some((item) => item.id === group.id) ? current : [...current, group]));
  }

  const liveLecture = useMemo(
    () => lectures.find((lecture) => lecture.status === "live" || lecture.status === "paused") ?? null,
    [lectures],
  );
  const filtering = query.trim().length > 0 || courseFilter !== "" || groupFilter !== "";
  const filteredLectures = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    return lectures.filter((lecture) =>
      (!courseFilter || lecture.course_id === courseFilter) &&
      (!groupFilter || (lecture.groups ?? []).some((group) => group.id === groupFilter)) &&
      (!needle || `${lecture.title} ${lecture.course_title ?? ""}`.toLocaleLowerCase().includes(needle)));
  }, [lectures, query, courseFilter, groupFilter]);
  // The group column and filter appear once any lecture names a group.
  const showGroups = useMemo(() => lectures.some((lecture) => (lecture.groups?.length ?? 0) > 0), [lectures]);
  const filterGroups = useMemo(
    () => groups.filter((group) => lectures.some((lecture) => lecture.groups?.some((item) => item.id === group.id))),
    [groups, lectures],
  );
  const lecturesByCourse = useMemo(() => {
    const counts = new Map<string, number>();
    for (const lecture of lectures) counts.set(lecture.course_id, (counts.get(lecture.course_id) ?? 0) + 1);
    return counts;
  }, [lectures]);

  const courseForm = (stacked: boolean) => (
    <form
      onSubmit={createCourse}
      noValidate
      className={cn("grid gap-3", !stacked && "sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end")}
    >
      <Input
        label={t("lectures.courseName")}
        value={courseTitle}
        onChange={(event) => {
          setCourseTitle(event.target.value);
          setCourseTitleError(null);
        }}
        error={courseTitleError}
        placeholder={t("lectures.courseExample")}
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
      <main id="main" className="container-page py-7 sm:py-10">
        {/* The page's main action, as on a course page; a running lecture's "Back to live" leads instead.
            With no lectures yet, the empty list carries the one "New lecture" button. */}
        <PageHeader
          title={t("lectures.title")}
          description={t("lectures.lede")}
          actions={!loading && courses.length > 0 && lectures.length > 0 ? (
            <Button variant={liveLecture ? "secondary" : "primary"} onClick={() => setNewLectureOpen(true)}>
              <Plus aria-hidden className="size-4" />
              {t("prof.home.new")}
            </Button>
          ) : null}
        />

        {/* The lecturer's help, always one row away; it opens on its own until a lecture has run to the end.
            A brand-new account meets the setup steps first, so the guide waits closed below the header. */}
        {!loading && !error ? (
          <SessionGuide
            professorId={session?.professorId}
            defaultOpen={courses.length > 0 && !lectures.some((lecture) => lecture.status === "ended")}
            className="mt-6"
          />
        ) : null}

        {error ? (
          <div className="mt-7">
            <ErrorState
              title={t("errors.generic")}
              body={t("errors.network")}
              action={<Button onClick={() => session && void load(session)}>{t("common.retry")}</Button>}
            />
          </div>
        ) : loading ? (
          <div className="mt-7 grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
            <Skeleton className="h-72 w-full rounded-[20px]" />
            <Skeleton className="h-56 w-full rounded-[20px]" />
          </div>
        ) : courses.length === 0 ? (
          <section className="app-panel app-panel-rose mt-7 p-6 sm:p-8" aria-labelledby="first-steps">
            <h2 id="first-steps" className="text-2xl font-semibold">{t("lectures.emptyTitle")}</h2>
            <p className="mt-2 max-w-2xl text-muted">{t("lectures.emptyBody")}</p>
            <ol className="mt-6 grid gap-4 md:grid-cols-3">
              {[1, 2, 3].map((step) => (
                <li key={step} className="flex gap-3 rounded-2xl border border-border bg-surface/80 p-4">
                  <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full bg-primary-soft text-sm font-semibold text-primary-strong">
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
                  {liveLecture.status === "paused" ? (
                    <p id="live-now" data-live-state="paused" className="flex items-center gap-2 text-sm font-semibold text-foreground">
                      <Pause aria-hidden className="size-3.5 fill-current" />
                      {t("lecture.paused")}
                    </p>
                  ) : (
                    <p id="live-now" data-live-state="live" className="flex items-center gap-2 text-sm font-semibold text-good-ink">
                      <span aria-hidden className="size-2.5 rounded-full bg-good motion-safe:animate-pulse" />
                      {t("lectures.liveNow")}
                    </p>
                  )}
                  <p className="mt-1.5 break-words text-xl font-semibold">{liveLecture.title}</p>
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

            <div className="mt-7 grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
              <section className="app-panel min-w-0 p-5 sm:p-7" aria-labelledby="recent-lectures">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 id="recent-lectures" className="text-xl font-semibold">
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
                {lectures.length >= FILTER_FROM ? (
                  <div role="search" className="mt-4 grid items-start gap-3 sm:grid-cols-[minmax(0,1fr)_14rem]">
                    <Input
                      type="search"
                      label={t("lectures.search")}
                      leading={<Search aria-hidden className="size-4" />}
                      placeholder={t("lectures.searchPlaceholder")}
                      value={query}
                      onChange={(event) => setQuery(event.target.value)}
                    />
                    <Select label={t("lectures.filterCourse")} value={courseFilter} onChange={(event) => setCourseFilter(event.target.value)}>
                      <option value="">{t("lectures.everyCourse")}</option>
                      {courses.map((course) => (
                        <option key={course.id} value={course.id}>{course.title}</option>
                      ))}
                    </Select>
                    <p className="sr-only" aria-live="polite">
                      {filtering ? t("lectures.matches", { count: filteredLectures.length }) : ""}
                    </p>
                  </div>
                ) : null}
                {showGroups && filterGroups.length > 1 ? (
                  <div className="mt-4 flex flex-wrap items-center gap-2">
                    <span id="group-filter" className="text-sm text-muted">{t("groups.filter")}</span>
                    <div role="group" aria-labelledby="group-filter" className="flex flex-wrap gap-1 rounded-xl border border-border bg-background/60 p-1">
                      {[{ id: "", label: t("groups.filter.all") }, ...filterGroups].map((group) => (
                        <button
                          key={group.id || "all"}
                          type="button"
                          aria-pressed={groupFilter === group.id}
                          onClick={() => setGroupFilter(group.id)}
                          className={cn(
                            "min-h-9 rounded-lg px-3 text-sm font-medium transition-colors",
                            groupFilter === group.id ? "bg-primary-soft text-primary-strong" : "text-muted hover:text-foreground",
                          )}
                        >
                          {group.label}
                        </button>
                      ))}
                    </div>
                    {lectures.length < FILTER_FROM ? (
                      <p className="sr-only" aria-live="polite">
                        {filtering ? t("lectures.matches", { count: filteredLectures.length }) : ""}
                      </p>
                    ) : null}
                  </div>
                ) : null}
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
                  filtering && filteredLectures.length === 0 ? (
                    <div className="mt-6 text-center">
                      <p className="text-sm text-muted">{t("lectures.noMatch")}</p>
                      <Button variant="ghost" className="mt-2" onClick={() => { setQuery(""); setCourseFilter(""); setGroupFilter(""); }}>
                        {t("lectures.clearFilters")}
                      </Button>
                    </div>
                  ) : filtering ? (
                    <LectureTable lectures={filteredLectures} showGroups={showGroups} onDelete={setDeleting} />
                  ) : (
                  <>
                    <LectureTable lectures={showAllLectures ? lectures : lectures.slice(0, RECENT_LIMIT)} showGroups={showGroups} onDelete={setDeleting} />
                    {!showAllLectures && lectures.length > RECENT_LIMIT ? (
                      <Button variant="ghost" className="mt-3 w-full" onClick={() => setShowAllLectures(true)}>
                        {t("lectures.showAll", { count: lectures.length })}
                      </Button>
                    ) : null}
                  </>
                  )
                )}
              </section>

              <div className="grid min-w-0 gap-6 xl:sticky xl:top-24">
              <aside className="app-panel app-panel-mint min-w-0 p-5 sm:p-6" aria-labelledby="courses-aside">
                <div className="flex items-baseline justify-between gap-2">
                  <h2 id="courses-aside" className="text-xl font-semibold">{t("lectures.courses")}</h2>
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

              <aside className="app-panel min-w-0 p-5 sm:p-6" aria-labelledby="groups-aside">
                <h2 id="groups-aside" className="text-xl font-semibold">{t("groups.title")}</h2>
                <p className="mt-1 text-sm leading-6 text-muted">{t("groups.hint")}</p>
                {groups.length > 0 ? (
                  <ul className="mt-3 divide-y divide-border">
                    {groups.map((group) => (
                      <li key={group.id} className="flex min-h-12 items-center justify-between gap-3 py-2">
                        <span className="flex min-w-0 items-center gap-2 font-semibold">
                          <Users aria-hidden className="size-4 shrink-0 text-good-ink" />
                          <span className="break-words">{group.label}</span>
                        </span>
                        <span className="shrink-0 text-sm text-muted">{tn("shell.count.lectures", group.lecture_count)}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
                <form onSubmit={createGroup} noValidate className="mt-4 grid gap-3 border-t border-border pt-4">
                  <Input
                    label={t("groups.newLabel")}
                    value={groupLabel}
                    onChange={(event) => {
                      setGroupLabel(event.target.value);
                      setGroupLabelError(null);
                    }}
                    error={groupLabelError}
                    placeholder={t("groups.example")}
                    maxLength={40}
                  />
                  <Button type="submit" variant="secondary" loading={creatingGroup} className="min-h-12">
                    <Plus aria-hidden className="size-4" />
                    {t("groups.add")}
                  </Button>
                </form>
              </aside>
              </div>
            </div>
          </>
        )}

        <DeleteLectureDialog
          lecture={deleting}
          onClose={() => setDeleting(null)}
          onDeleted={(id) => {
            // The Groups panel counts lectures, so it follows the deletion without a reload.
            const gone = new Set((deleting?.groups ?? []).map((group) => group.id));
            setGroups((current) => current.map((group) => gone.has(group.id)
              ? { ...group, lecture_count: Math.max(0, group.lecture_count - 1) }
              : group));
            setLectures((current) => current.filter((item) => item.lecture_id !== id));
          }}
        />
        <NewLectureDialog
          open={newLectureOpen}
          onClose={() => setNewLectureOpen(false)}
          courses={courses}
          courseId={courseId}
          groups={groups}
          lectures={lectures}
          onGroupCreated={addGroup}
        />
      </main>
    </div>
  );
}

function LectureTable({ lectures, showGroups, onDelete }: { lectures: Lecture[]; showGroups: boolean; onDelete: (lecture: Lecture) => void }) {
  const { t, locale } = useI18n();
  return (
    <div className="mt-4">
      <table className="w-full border-collapse text-left max-md:block">
        <thead className="max-md:sr-only">
          <tr className="border-b border-border text-sm text-muted">
            <th scope="col" className="py-2 pr-4 font-medium">{t("lectures.colLecture")}</th>
            {showGroups ? <th scope="col" className="py-2 pr-4 font-medium">{t("groups.col")}</th> : null}
            <th scope="col" className="py-2 pr-4 font-medium">{t("lectures.colResult")}</th>
            <th scope="col" className="py-2 pr-4 font-medium">{t("lectures.colDate")}</th>
            <th scope="col" className="py-2 text-right font-medium">
              <span className="sr-only">{t("lectures.colAction")}</span>
            </th>
          </tr>
        </thead>
        {/* On a phone each row stacks its cells but stays a divided row of the one list, not a card in a card. */}
        <tbody className="max-md:block">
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
                className="border-b border-border/80 align-top last:border-b-0 max-md:grid max-md:gap-2 max-md:py-4"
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
                {showGroups ? (
                  <td className="py-3.5 pr-4 max-md:p-0">
                    {(lecture.groups?.length ?? 0) > 0 ? (
                      <span className="flex flex-wrap gap-1.5">
                        {lecture.groups?.map((group) => <GroupChip key={group.id} label={group.label} />)}
                      </span>
                    ) : (
                      <span className="text-sm text-muted max-md:hidden">{t("groups.none")}</span>
                    )}
                  </td>
                ) : null}
                <td className="py-3.5 pr-4 text-sm max-md:p-0">
                  <LectureResult lecture={lecture} />
                </td>
                <td className="whitespace-nowrap py-3.5 pr-4 text-sm text-muted max-md:p-0">
                  {lectureDate(lecture, locale, { time: true })}
                </td>
                <td className="py-2.5 text-right max-md:p-0 max-md:text-left">
                  {/* One action per lecture. AI permissions belong to the course: its page carries them as a tab. */}
                  <div className="flex items-center justify-end gap-1.5 max-md:justify-start">
                    <Link
                      href={action.href}
                      className={cn(buttonClasses({ variant: "secondary", size: "sm" }), "whitespace-nowrap")}
                    >
                      {action.label}
                    </Link>
                    {ended ? (
                      <RowMenu
                        label={t("lectures.more", { title: lecture.title })}
                        items={[{ label: t("lectures.delete"), tone: "danger", onSelect: () => onDelete(lecture) }]}
                      />
                    ) : null}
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
