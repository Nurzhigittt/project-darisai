"use client";
import { ArrowRight, Layers3, Trash2 } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { Button, buttonClasses } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import { formatDate } from "@/lib/format-date";
import { useI18n } from "@/lib/i18n";
import { forgetLecture, listSessions, listConfirmedSignals, listStoredGapCards, type LocalSession } from "@/lib/storage/db";

type Entry = { session: LocalSession; signals: number; cards: number };
export function LearningLibrary() {
  const { t, locale } = useI18n();
  const { push } = useToast();
  const [entries, setEntries] = useState<Entry[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<LocalSession | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const load = useCallback(async () => {
    const sessions = await listSessions();
    return Promise.all(sessions.map(async (session) => ({ session, signals: (await listConfirmedSignals(session.lectureId)).length, cards: (await listStoredGapCards(session.lectureId)).length })));
  }, []);
  useEffect(() => { let active = true; void load().then((data) => { if (active) { setEntries(data); setLoading(false); } }); return () => { active = false; }; }, [load]);
  async function clear() {
    if (!selected || busy) return;
    setBusy(true); setMessage(null);
    try {
      const removed = await forgetLecture(selected.lectureId);
      const next = await load(); setEntries(next);
      const stillListed = next.some((item) => item.session.lectureId === selected.lectureId);
      // Success shows as a toast, visible wherever the list is scrolled; a failure stays on the page.
      if (!removed || stillListed) setMessage("library.clearFailed");
      else push({ title: t("library.cleared"), tone: "success" });
      setSelected(null);
    } catch { setMessage("library.clearFailed"); } finally { setBusy(false); }
  }
  return <div className="app-page">
    <SiteHeader current="materials" />
    <main id="main" className="container-page py-8 sm:py-12">
      <div className="app-hero">
        <h1 className="type-page-title">{t("materials.title")}</h1>
        <p className="mt-4 max-w-2xl text-base leading-7 text-muted sm:text-lg">{t("library.local")}</p>
      </div>
      {message ? <p className="app-panel app-panel-mint mt-6 p-5 text-sm leading-6" role="status">{t(message)}</p> : null}
      {loading ? <div className="app-panel mt-8 space-y-5 p-6 sm:p-8" role="status">
        <p className="text-sm text-muted">{t("library.loading")}</p>
        <Skeleton className="h-8 w-2/3" /><Skeleton className="h-28 w-full" />
      </div> : !entries.length ? <div className="mt-8">
        <EmptyState
          icon={<Layers3 aria-hidden className="size-6" />}
          title={t("library.empty")}
          body={t("library.emptyBody")}
          action={<Link href="/#join" className={buttonClasses()}>{t("nav.join")}<ArrowRight aria-hidden className="size-4" /></Link>}
        />
      </div> : <ul className="mt-8 grid gap-6 md:grid-cols-2">
        {entries.map(({ session, signals, cards }) => <li key={session.lectureId} className="app-panel flex min-w-0 flex-col p-6 sm:p-8">
          <h2 className="break-words text-2xl font-semibold leading-snug">{session.lecture.title}</h2>
          <p className="mt-2 text-sm font-medium leading-6 text-muted">
            {session.lecture.course_title ? <>{session.lecture.course_title}<span aria-hidden> · </span></> : null}
            <time dateTime={session.joinedAt}>{formatDate(session.joinedAt, locale, { year: true })}</time>
          </p>
          <p className="mb-7 mt-1 text-sm leading-6 text-muted">{t("library.counts", { signals, cards })}</p>
          <div className="mt-auto flex flex-wrap items-center gap-3 border-t border-border/70 pt-6">
            <Link href={`/replay/${session.lectureId}`} className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-gradient-to-br from-primary to-primary-strong px-5 py-3 text-sm font-medium text-primary-foreground shadow-soft hover:brightness-110">
              {t("learning.replay")}<ArrowRight aria-hidden className="size-4" />
            </Link>
            <Link href={`/materials/${session.lectureId}`} className="inline-flex min-h-12 items-center rounded-2xl border border-border bg-surface/70 px-5 py-3 text-sm font-semibold hover:bg-primary-soft">{t("learning.cards")}</Link>
          </div>
          {/* Deleting is not a review action: it sits apart, in the danger colour, behind a confirmation. */}
          <button type="button" onClick={() => setSelected(session)} className="mt-3 inline-flex min-h-11 items-center gap-2 self-start rounded-lg px-1 text-sm font-semibold text-danger underline-offset-4 hover:underline">
            <Trash2 aria-hidden className="size-4" />{t("library.clear")}
          </button>
        </li>)}
      </ul>}
      <Dialog open={Boolean(selected)} onClose={() => { if (!busy) setSelected(null); }} title={t("library.confirmTitle")} description={t("library.confirmBody")}>
        <div className="flex flex-wrap justify-end gap-3"><Button variant="secondary" disabled={busy} onClick={() => setSelected(null)} data-autofocus>{t("library.cancel")}</Button><Button variant="danger" disabled={busy} onClick={() => void clear()}>{t("library.confirm")}</Button></div>
      </Dialog>
    </main>
    <SiteFooter />
  </div>;
}
