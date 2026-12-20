"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { useToast } from "@/components/ui/toast";
import { listLabels } from "@/features/groups/group-chip";
import { GroupPicker } from "@/features/groups/group-picker";
import { presetClosesAt, ReviewWindowField } from "@/features/groups/review-window";
import { api, ApiError, type Course, type Group, type GroupRef, type Lecture } from "@/lib/api/client";
import { useProfessorSession } from "@/lib/hooks/use-professor-session";
import { useI18n } from "@/lib/i18n";

type Language = "en" | "ru" | "kk";

const NO_LECTURES: Lecture[] = [];

/**
 * Creates a lecture and opens its live screen. Shared by the lecture list and a course page,
 * so a lecturer can start a lecture from wherever they are.
 */
export function NewLectureDialog({
  open,
  onClose,
  courses,
  courseId: preferredCourseId,
  groups: knownGroups,
  lectures = NO_LECTURES,
  onGroupCreated,
}: {
  open: boolean;
  onClose: () => void;
  courses: Course[];
  /** The course to preselect: the one being viewed or the one just created. */
  courseId?: string;
  /** The professor's groups, when the page already has them; otherwise the dialog loads them. */
  groups?: Group[];
  /** Earlier lectures, newest first: the course's last lecture names the groups to preselect. */
  lectures?: Lecture[];
  onGroupCreated?: (group: Group) => void;
}) {
  const { t, locale } = useI18n();
  const groupsLabelId = useId();
  const router = useRouter();
  const { requireSession, handleUnauthorized } = useProfessorSession();
  const { push } = useToast();
  const [courseId, setCourseId] = useState(preferredCourseId ?? courses[0]?.id ?? "");
  const [title, setTitle] = useState("");
  const [titleError, setTitleError] = useState<string | null>(null);
  const [language, setLanguage] = useState<Language>(locale);
  const [creating, setCreating] = useState(false);
  const [loadedGroups, setLoadedGroups] = useState<Group[]>([]);
  const groups: GroupRef[] = knownGroups ?? loadedGroups;
  const [groupIds, setGroupIds] = useState<string[]>([]);
  const [closesAt, setClosesAt] = useState<Date>(() => presetClosesAt("three"));
  const lastUsed = useMemo(
    () => lectures.find((lecture) => lecture.course_id === courseId && (lecture.groups?.length ?? 0) > 0)?.groups ?? [],
    [lectures, courseId],
  );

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

  // A page that does not carry the professor's groups (a course page) has the dialog fetch them.
  useEffect(() => {
    if (!open || knownGroups) return;
    const session = requireSession();
    if (!session) return;
    const controller = new AbortController();
    api.listGroups(session.accessToken, controller.signal).then(setLoadedGroups, () => setLoadedGroups([]));
    return () => controller.abort();
  }, [open, knownGroups, requireSession]);

  // Each time the dialog opens, and when the course changes, start from that course's last groups.
  const lastUsedKey = lastUsed.map((group) => group.id).join(",");
  useEffect(() => {
    if (!open) return;
    setGroupIds(lastUsedKey ? lastUsedKey.split(",") : []);
  }, [open, lastUsedKey]);

  useEffect(() => {
    if (open) setClosesAt(presetClosesAt("three"));
  }, [open]);

  async function createGroup(label: string): Promise<GroupRef | null> {
    const session = requireSession();
    if (!session) return null;
    try {
      const group = await api.createGroup(session.accessToken, label);
      if (!knownGroups) {
        setLoadedGroups((current) => (current.some((item) => item.id === group.id) ? current : [...current, group]));
      }
      onGroupCreated?.(group);
      return group;
    } catch (caught) {
      if (handleUnauthorized(caught)) return null;
      push({ title: caught instanceof ApiError ? t("errors.generic") : t("errors.network"), tone: "error" });
      return null;
    }
  }

  const chosenLabels = groups.filter((group) => groupIds.includes(group.id)).map((group) => group.label);
  const preselected = lastUsed.length > 0 && lastUsed.every((group) => groupIds.includes(group.id)) && groupIds.length === lastUsed.length;

  async function createLecture(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const session = requireSession();
    if (!session || !courseId) return;
    if (title.trim().length < 2) {
      setTitleError(t("form.minTwo"));
      return;
    }
    if (closesAt.getTime() <= Date.now()) return;
    setCreating(true);
    try {
      const lecture = await api.createLecture(session.accessToken, {
        course_id: courseId,
        title: title.trim(),
        language,
        group_ids: groupIds,
        replay_closes_at: closesAt.toISOString(),
      });
      router.push(`/lectures/${lecture.lecture_id}/live`);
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
    <Dialog
      open={open}
      onClose={onClose}
      title={t("prof.home.new")}
      closeLabel={t("common.close")}
      className="max-h-[94vh] w-[min(94vw,640px)] overflow-y-auto"
    >
      <form onSubmit={createLecture} className="space-y-4 pb-5" noValidate>
        <Select label={t("prof.home.course")} value={courseId} onChange={(event) => setCourseId(event.target.value)}>
          {courses.map((course) => (
            <option key={course.id} value={course.id}>
              {course.title}
            </option>
          ))}
        </Select>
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
        <Select
          label={t("prof.home.language")}
          value={language}
          onChange={(event) => setLanguage(event.target.value as Language)}
        >
          <option value="en">English</option>
          <option value="ru">Русский</option>
          <option value="kk">Қазақша</option>
        </Select>
        <div>
          <p id={groupsLabelId} className="mb-2 text-sm font-semibold">
            {t("groups.many")} <span className="font-normal text-muted">· {t("groups.pickMany")}</span>
          </p>
          <GroupPicker
            groups={groups}
            selected={groupIds}
            onChange={setGroupIds}
            onCreate={createGroup}
            labelledBy={groupsLabelId}
          />
          {chosenLabels.length > 1 ? (
            <p className="mt-2.5 rounded-xl bg-primary-soft px-3 py-2 text-sm leading-6 text-primary-strong">
              {t("groups.oneLecture", { list: listLabels(chosenLabels, (rest, last) => t("groups.and", { rest, last })) })}
            </p>
          ) : preselected ? (
            <p className="mt-2 text-sm leading-6 text-muted">{t("groups.lastUsed")}</p>
          ) : null}
        </div>
        <ReviewWindowField value={closesAt} onChange={(next) => setClosesAt(next)} />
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
