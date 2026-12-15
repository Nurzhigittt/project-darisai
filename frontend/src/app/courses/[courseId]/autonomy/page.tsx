import type { Metadata } from "next";

import { AutonomyScreen } from "@/features/autonomy/autonomy-screen";

export const metadata: Metadata = { title: "AI permissions", robots: { index: false, follow: false } };

export default async function CourseAutonomyPage({ params }: { params: Promise<{ courseId: string }> }) {
  const { courseId } = await params;
  return <AutonomyScreen courseId={courseId} />;
}
