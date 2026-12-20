"use client";

import { Plus, Users } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";

import { AppHeader } from "@/components/app-header";
import { CoursesSectionTabs } from "@/components/shell/course-tabs";
import { PageHeader } from "@/components/shell/page-header";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import { api, ApiError, type Group } from "@/lib/api/client";
import { useProfessorSession } from "@/lib/hooks/use-professor-session";
import { useI18n } from "@/lib/i18n";

/** The professor's student groups. A group is only a name: students never sign up to one. */
export function GroupsScreen() {
  const { t, tn } = useI18n();
  const { requireSession, handleUnauthorized } = useProfessorSession();
  const { push } = useToast();
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [label, setLabel] = useState("");
  const [labelError, setLabelError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    const session = requireSession();
    if (!session) return;
    setFailed(false);
    try {
      setGroups(await api.listGroups(session.accessToken));
    } catch (caught) {
      if (!handleUnauthorized(caught)) setFailed(true);
    }
  }, [requireSession, handleUnauthorized]);

  useEffect(() => { void load(); }, [load]);

  async function createGroup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const session = requireSession();
    if (!session) return;
    const name = label.split(/\s+/).filter(Boolean).join(" ");
    if (!name) {
      setLabelError(t("groups.labelRequired"));
      return;
    }
    setCreating(true);
    try {
      const group = await api.createGroup(session.accessToken, name);
      setGroups((current) => (current?.some((item) => item.id === group.id) ? current : [...(current ?? []), group]));
      setLabel("");
      push({ title: t("groups.created", { label: group.label }), tone: "success" });
    } catch (caught) {
      if (handleUnauthorized(caught)) return;
      push({ title: t(caught instanceof ApiError ? "errors.generic" : "errors.network"), tone: "error" });
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="app-page">
      <AppHeader variant="professor" current="courses" />
      <main id="main" className="container-page py-7 sm:py-10">
        <PageHeader
          title={t("groups.title")}
          description={t("groups.page.lede")}
          tabs={<CoursesSectionTabs current="groups" />}
        />
        {failed ? (
          <div className="mt-7">
            <ErrorState
              title={t("errors.generic")}
              body={t("errors.network")}
              action={<Button onClick={() => void load()}>{t("common.retry")}</Button>}
            />
          </div>
        ) : groups === null ? (
          <Skeleton className="mt-7 h-56 w-full rounded-[20px]" />
        ) : (
          <section className="app-panel mt-7 min-w-0 p-5 sm:p-7" aria-label={t("groups.title")}>
            <p className="text-sm leading-6 text-muted">{t("groups.hint")}</p>
            <form onSubmit={createGroup} noValidate className="mt-4 grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
              <Input
                label={t("groups.newLabel")}
                value={label}
                onChange={(event) => {
                  setLabel(event.target.value);
                  setLabelError(null);
                }}
                error={labelError}
                placeholder={t("groups.example")}
                maxLength={40}
              />
              <Button type="submit" loading={creating} className="min-h-12">
                <Plus aria-hidden className="size-4" />
                {t("groups.add")}
              </Button>
            </form>
            {groups.length === 0 ? (
              <p className="mt-6 text-muted">{t("groups.page.empty")}</p>
            ) : (
              <ul className="mt-5 divide-y divide-border border-t border-border">
                {groups.map((group) => (
                  <li key={group.id} className="flex min-h-14 items-center justify-between gap-3 py-2">
                    <span className="flex min-w-0 items-center gap-2 font-semibold">
                      <Users aria-hidden className="size-4 shrink-0 text-good-ink" />
                      <span className="break-words">{group.label}</span>
                    </span>
                    <span className="shrink-0 text-sm text-muted">{tn("shell.count.lectures", group.lecture_count)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
