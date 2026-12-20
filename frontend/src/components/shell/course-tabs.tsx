"use client";

import { Tabs } from "@/components/ui/tabs";
import { useI18n } from "@/lib/i18n";

/** The views of one course: its lectures, its hard topics and its AI permissions. */
export function CourseTabs({ courseId, current }: { courseId: string; current: "lectures" | "history" | "autonomy" }) {
  const { t } = useI18n();
  return (
    <Tabs
      label={t("course.tabs.label")}
      current={current}
      tabs={[
        { id: "lectures", href: `/courses/${courseId}`, label: t("course.tabs.lectures") },
        { id: "history", href: `/courses/${courseId}/memory`, label: t("course.tabs.history") },
        { id: "autonomy", href: `/courses/${courseId}/autonomy`, label: t("course.tabs.autonomy") },
      ]}
    />
  );
}

/** The Courses section of the professor header: the courses themselves and the student groups. */
export function CoursesSectionTabs({ current }: { current: "courses" | "groups" }) {
  const { t } = useI18n();
  return (
    <Tabs
      label={t("course.tabs.label")}
      current={current}
      tabs={[
        { id: "courses", href: "/courses", label: t("courses.title") },
        { id: "groups", href: "/groups", label: t("groups.title") },
      ]}
    />
  );
}
