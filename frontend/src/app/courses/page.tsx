import type { Metadata } from "next";

import { CoursesScreen } from "@/features/courses/courses-screen";

export const metadata: Metadata = { title: "Courses", robots: { index: false, follow: false } };

export default function CoursesPage() {
  return <CoursesScreen />;
}
