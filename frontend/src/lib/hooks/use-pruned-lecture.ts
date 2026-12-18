"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { useToast } from "@/components/ui/toast";
import { useI18n } from "@/lib/i18n";
import { pruneDeletedLectures } from "@/lib/storage/prune";

/** On a lecture's own page: if the lecturer deleted it, erase it and leave for My materials. */
export function usePrunedLecture(lectureId: string): void {
  const router = useRouter();
  const { push } = useToast();
  const { t } = useI18n();

  useEffect(() => {
    let active = true;
    void pruneDeletedLectures([lectureId]).then(([removed]) => {
      if (!removed || !active) return;
      push({ title: t("study.lib.deletedByLecturer", { title: removed.title }), tone: "info" });
      router.replace("/materials");
    });
    return () => { active = false; };
    // Checked once per lecture; the toast and router identities do not matter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lectureId]);
}
