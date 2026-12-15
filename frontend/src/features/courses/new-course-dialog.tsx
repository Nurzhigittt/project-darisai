"use client";

import { Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api/client";
import { useProfessorSession } from "@/lib/hooks/use-professor-session";
import { useI18n } from "@/lib/i18n";

/** Creates a course and opens it, where the first lecture is one button away. */
export function NewCourseDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useI18n();
  const router = useRouter();
  const { requireSession, handleUnauthorized } = useProfessorSession();
  const { push } = useToast();
  const [title, setTitle] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  async function createCourse(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const session = requireSession();
    if (!session) return;
    if (title.trim().length < 2) {
      setError(t("form.minTwo"));
      return;
    }
    setCreating(true);
    try {
      const course = await api.createCourse(session.accessToken, title.trim());
      router.push(`/courses/${course.id}`);
    } catch (caught) {
      setCreating(false);
      if (handleUnauthorized(caught)) return;
      if (caught instanceof ApiError) {
        push({ title: t("errors.generic"), tone: "error" });
      } else {
        push({ title: t("errors.network"), tone: "error" });
      }
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title={t("lectures.newCourse")} closeLabel={t("common.close")}>
      <form onSubmit={createCourse} className="space-y-4 pb-5" noValidate>
        <Input
          label={t("lectures.courseName")}
          value={title}
          onChange={(event) => {
            setTitle(event.target.value);
            setError(null);
          }}
          error={error}
          placeholder={t("lectures.courseExample")}
          required
          minLength={2}
        />
        <div className="flex flex-col-reverse gap-3 pt-1 sm:flex-row sm:justify-end">
          <Button type="button" variant="ghost" size="lg" onClick={onClose} disabled={creating}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" size="lg" loading={creating}>
            <Plus aria-hidden className="size-4" />
            {t("lectures.createCourse")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
