import { api } from "@/lib/api/client";
import { forgetLecture, getSession } from "@/lib/storage/db";

export type PrunedLecture = { lectureId: string; title: string };

/**
 * Erases the local copy of every lecture the server explicitly reports as deleted.
 * One request per lecture and no token, so the server cannot link a device's lectures.
 * Anything short of `available: false` (offline, errors, odd answers) keeps the data.
 */
export async function pruneDeletedLectures(lectureIds: string[]): Promise<PrunedLecture[]> {
  const removed: PrunedLecture[] = [];
  for (const lectureId of lectureIds) {
    try {
      const answer = await api.lectureAvailability(lectureId);
      if (answer?.available !== false) continue;
      const session = await getSession(lectureId);
      if (session && (await forgetLecture(lectureId))) {
        removed.push({ lectureId, title: session.lecture.title });
      }
    } catch {
      // Keep the data; the next visit asks again.
    }
  }
  return removed;
}
