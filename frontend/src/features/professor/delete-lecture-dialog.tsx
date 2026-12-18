"use client";

import { Trash2 } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast";
import { api, ApiError, type Lecture } from "@/lib/api/client";
import { useProfessorSession } from "@/lib/hooks/use-professor-session";
import { useI18n } from "@/lib/i18n";

import { lectureDate } from "./lecture-row";

/** Confirms the permanent deletion of one finished lecture. */
export function DeleteLectureDialog({ lecture, onClose, onDeleted }: {
  lecture: Lecture | null;
  onClose: () => void;
  onDeleted: (lectureId: string) => void;
}) {
  const { t, locale } = useI18n();
  const { push } = useToast();
  const { requireSession, handleUnauthorized } = useProfessorSession();
  const [busy, setBusy] = useState(false);

  async function remove() {
    const session = requireSession();
    if (!lecture || !session || busy) return;
    setBusy(true);
    try {
      try {
        await api.deleteLecture(session.accessToken, lecture.lecture_id);
      } catch (caught) {
        // Already deleted elsewhere (another tab): the goal is reached.
        if (!(caught instanceof ApiError && caught.status === 404)) throw caught;
      }
      push({ title: t("lectures.delete.done"), tone: "success" });
      onDeleted(lecture.lecture_id);
      onClose();
    } catch (caught) {
      if (!handleUnauthorized(caught)) push({ title: t("lectures.delete.failed"), tone: "error" });
      onClose();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={Boolean(lecture)}
      onClose={() => { if (!busy) onClose(); }}
      title={t("lectures.delete.title")}
      description={t("lectures.delete.body")}
      closeLabel={t("library.cancel")}
      icon={<Trash2 className="size-[22px]" />}
      className="w-[min(92vw,460px)] rounded-3xl"
    >
      {lecture ? (
        <div className="rounded-[14px] border border-border/70 bg-background px-4 py-3.5">
          <p className="break-words font-display text-base font-semibold">{lecture.title}</p>
          <p className="mt-1 text-sm text-muted">
            {lectureDate(lecture, locale, { time: true })}
            {lecture.course_title ? ` · ${lecture.course_title}` : ""}
          </p>
        </div>
      ) : null}
      <div className="mt-5 grid grid-cols-2 gap-2.5">
        <Button variant="secondary" size="lg" disabled={busy} onClick={onClose} data-autofocus>{t("lectures.delete.keep")}</Button>
        <Button variant="danger" size="lg" disabled={busy} onClick={() => void remove()}>{t("lectures.delete.confirm")}</Button>
      </div>
    </Dialog>
  );
}
