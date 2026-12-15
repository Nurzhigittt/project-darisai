"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { api, ApiError, type Course } from "@/lib/api/client";
import { useProfessorSession } from "@/lib/hooks/use-professor-session";
import { useI18n } from "@/lib/i18n";

export const selectClass =
  "min-h-12 w-full rounded-xl border border-control bg-surface px-4 text-base font-normal outline-none focus:border-primary focus:ring-1 focus:ring-primary";

type Language = "en" | "ru" | "kk";

/**
 * Creates a lecture and opens its live screen. Shared by the lecture list and a course page,
 * so a lecturer can start a lecture from wherever they are.
 */
export function NewLectureDialog({
  open,
  onClose,
  courses,
  courseId: preferredCourseId,
}: {
  open: boolean;
  onClose: () => void;
  courses: Course[];
  /** The course to preselect: the one being viewed or the one just created. */
  courseId?: string;
}) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const { requireSession, handleUnauthorized } = useProfessorSession();
  const { push } = useToast();
  const [courseId, setCourseId] = useState(preferredCourseId ?? courses[0]?.id ?? "");
  const [title, setTitle] = useState("");
  const [titleError, setTitleError] = useState<string | null>(null);
  const [language, setLanguage] = useState<Language>(locale);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    setLanguage(locale);
  }, [locale]);

  useEffect(() => {
    if (!open) return;
    setCourseId((current) => {
      if (preferredCourseId && courses.some((course) => course.id === preferredCourseId)) return preferredCourseId;
      return courses.some((course) => course.id === current) ? current : courses[0]?.id ?? "";
    });
  }, [open, preferredCourseId, courses]);

  async function createLecture(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const session = requireSession();
    if (!session || !courseId) return;
    if (title.trim().length < 2) {
      setTitleError(t("form.minTwo"));
      return;
    }
    setCreating(true);
    try {
      const lecture = await api.createLecture(session.accessToken, {
        course_id: courseId,
        title: title.trim(),
        language,
      });
      router.push(`/p/${lecture.lecture_id}`);
    } catch (caught) {
      setCreating(false);
      if (handleUnauthorized(caught)) return;
      if (caught instanceof ApiError) {
        push({ title: t("errors.generic"), tone: "error" });
      } else {
        push({ title: t("errors.network"), tone: "error" });
      }
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title={t("prof.home.new")} closeLabel={t("common.close")}>
      <form onSubmit={createLecture} className="space-y-4 pb-5" noValidate>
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
          onChange={(event) => {
            setTitle(event.target.value);
            setTitleError(null);
          }}
          error={titleError}
          placeholder={t("prof.home.lectureExample")}
          required
          minLength={2}
          maxLength={200}
        />
        <label className="block space-y-2 text-sm font-semibold">
          {t("prof.home.language")}
          <select
            value={language}
            onChange={(event) => setLanguage(event.target.value as Language)}
            className={selectClass}
          >
            <option value="en">English</option>
            <option value="ru">Русский</option>
            <option value="kk">Қазақша</option>
          </select>
        </label>
        {/* A spoken way out next to the action, not only the corner ×. */}
        <div className="flex flex-col-reverse gap-3 pt-1 sm:flex-row sm:justify-end">
          <Button type="button" variant="ghost" size="lg" onClick={onClose} disabled={creating}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" size="lg" loading={creating}>
            {creating ? t("prof.home.creating") : t("prof.home.create")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
