import type { Metadata } from "next";

import { AutonomyRedirect } from "@/features/autonomy/autonomy-redirect";

export const metadata: Metadata = { title: "AI permissions", robots: { index: false, follow: false } };

/** The former lecture-addressed URL: it finds the lecture's course and moves to the course page. */
export default async function AutonomyPage({ params }: { params: Promise<{ lectureId: string }> }) {
  const { lectureId } = await params;
  return <AutonomyRedirect key={lectureId} lectureId={lectureId} />;
}
