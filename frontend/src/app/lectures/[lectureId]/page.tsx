import type { Metadata } from "next";

import { LectureRedirect } from "@/features/professor/lecture-redirect";

export const metadata: Metadata = { title: "Lecture" };

export default async function LecturePage({ params }: { params: Promise<{ lectureId: string }> }) {
  const { lectureId } = await params;
  return <LectureRedirect lectureId={lectureId} />;
}
