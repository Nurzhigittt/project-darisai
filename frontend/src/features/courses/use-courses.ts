"use client";

import { useCallback } from "react";

import { api, type Course, type Lecture } from "@/lib/api/client";
import { SKIP_REQUEST, useApiResource } from "@/lib/hooks/use-api-resource";
import { useProfessorSession } from "@/lib/hooks/use-professor-session";

export type CoursesData = { courses: Course[]; lectures: Lecture[] };

/** The professor's courses with all their lectures; the API has no per-course lecture filter. */
export function useCourses() {
  const { requireSession, handleUnauthorized } = useProfessorSession();
  const load = useCallback(async () => {
    const session = requireSession();
    if (!session) return SKIP_REQUEST;
    const [courses, lectures] = await Promise.all([
      api.listCourses(session.accessToken),
      api.listLectures(session.accessToken),
    ]);
    return { courses, lectures } satisfies CoursesData;
  }, [requireSession]);
  return useApiResource<CoursesData>(load, { handleError: handleUnauthorized });
}
