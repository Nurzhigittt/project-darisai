import type { Metadata } from "next";

import { CourseScreen } from "@/features/courses/course-screen";

export const metadata: Metadata = { title: "Course", robots: { index: false, follow: false } };

export default async function CoursePage({ params }: { params: Promise<{ courseId: string }> }) {
  const { courseId } = await params;
  return <CourseScreen key={courseId} courseId={courseId} />;
}
