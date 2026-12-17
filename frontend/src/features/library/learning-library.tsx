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
import { hasValidReplayAccess } from "@/lib/storage/access";
import { forgetLecture, listSessions, listConfirmedSignals, listStoredGapCards, type LocalSession } from "@/lib/storage/db";
import { cn } from "@/lib/utils";

type Entry = { session: LocalSession; signals: number; cards: number };

// On a phone each row stacks into a block; from `sm` up it is a plain table.
const th = "px-3 pb-2.5 text-left text-xs font-medium text-muted first:pl-0 last:pr-0";
const td = "align-top max-sm:block max-sm:px-0 sm:px-3 sm:py-4 sm:first:pl-0 sm:last:pr-0";

/**
 * My materials: the lectures this device joined, as a working table. A compact title,
 * one row per lecture with its counts and whether its review is still open, and the
 * actions at the end of the row.
 */
export function LearningLibrary() {
  const { t, tn, locale } = useI18n();
  const { push } = useToast();
  const [entries, setEntries] = useState<Entry[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<LocalSession | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [now] = useState(() => Date.now());
  const load = useCallback(async () => {
    const sessions = await listSessions();
    const rows = await Promise.all(sessions.map(async (session) => ({ session, signals: (await listConfirmedSignals(session.lectureId)).length, cards: (await listStoredGapCards(session.lectureId)).length })));
    // Newest first: the lecture just attended is the one a student comes back for.
    return rows.sort((a, b) => b.session.joinedAt.localeCompare(a.session.joinedAt));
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
    <main id="main" className="container-page py-8 sm:py-10">
      <div className="flex items-baseline justify-between gap-4 border-b border-border pb-4">
        <h1 id="materials-title" className="font-display text-2xl font-semibold tracking-tight sm:text-[1.75rem]">{t("materials.title")}</h1>
        {!loading && entries.length ? <div className="flex items-baseline gap-4">
          <p className="text-sm tabular-nums text-muted">{tn("shell.count.lectures", entries.length)}</p>
          <Link href="/materials/cards" className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-primary underline-offset-4 hover:underline">{t("gapcards.allTitle")}<ArrowRight aria-hidden className="size-4" /></Link>
        </div> : null}
      </div>
      {message ? <p className="app-panel app-panel-mint mt-6 p-5 text-sm leading-6" role="status">{t(message)}</p> : null}
      {loading ? <div className="mt-2" role="status" aria-label={t("library.loading")}>
        {[0, 1, 2].map((row) => <div key={row} className="flex items-center gap-6 border-b border-border/70 py-5">
          <Skeleton className="h-5 w-2/5" /><Skeleton className="ml-auto h-5 w-16" /><Skeleton className="h-5 w-24" />
        </div>)}
      </div> : !entries.length ? <div className="mt-8">
        <EmptyState
          icon={<Layers3 aria-hidden className="size-6" />}
          title={t("library.empty")}
          body={t("library.emptyBody")}
          action={<Link href="/#join" className={buttonClasses()}>{t("nav.join")}<ArrowRight aria-hidden className="size-4" /></Link>}
        />
      </div> : <table aria-labelledby="materials-title" className="mt-2 w-full border-collapse text-sm">
        <thead className="max-sm:sr-only">
          <tr className="border-b border-border">
            <th scope="col" className={cn(th, "pt-4")}>{t("library.colLecture")}</th>
            <th scope="col" className={cn(th, "pt-4")}>{t("library.colJoined")}</th>
            <th scope="col" className={cn(th, "pt-4 text-right")}>{t("library.colSignals")}</th>
            <th scope="col" className={cn(th, "pt-4 text-right")}>{t("library.colCards")}</th>
            <th scope="col" className={cn(th, "pt-4")}>{t("library.colReview")}</th>
            <th scope="col" className={cn(th, "pt-4")}><span className="sr-only">{t("library.colActions")}</span></th>
          </tr>
        </thead>
        <tbody>
          {entries.map(({ session, signals, cards }) => {
            const open = hasValidReplayAccess(session, now);
            const title = session.lecture.title;
            return <tr key={session.lectureId} className="border-b border-border/70 max-sm:relative max-sm:flex max-sm:flex-wrap max-sm:gap-x-5 max-sm:gap-y-1.5 max-sm:py-4">
              <th scope="row" className={cn(td, "text-left font-normal max-sm:w-full max-sm:pr-12")}>
                <span className="block break-words text-base font-semibold leading-snug">{title}</span>
                {session.lecture.course_title ? <span className="mt-0.5 block text-muted">{session.lecture.course_title}</span> : null}
              </th>
              <td className={cn(td, "whitespace-nowrap text-muted max-sm:w-full")}>
                <time dateTime={session.joinedAt}>{formatDate(session.joinedAt, locale, { year: true })}</time>
              </td>
              <td className={cn(td, "tabular-nums sm:text-right max-sm:inline")}>
                <span className="text-muted sm:hidden">{t("library.colSignals")} </span>{signals}
              </td>
              <td className={cn(td, "tabular-nums sm:text-right max-sm:inline")}>
                <span className="text-muted sm:hidden">{t("library.colCards")} </span>{cards}
              </td>
              <td className={cn(td, "max-sm:w-full")}>
                <span className="inline-flex items-center gap-2 whitespace-nowrap">
                  <span aria-hidden className={cn("size-2 rounded-full", open ? "bg-good" : "bg-muted/50")} />
                  {open
                    ? t("library.openUntil", { date: formatDate(session.replayTokenExpiresAt, locale) })
                    : <span className="text-muted">{t("library.closed")}</span>}
                </span>
              </td>
              <td className={cn(td, "max-sm:w-full max-sm:pt-2")}>
                <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap sm:justify-end">
                  {open ? <Link href={`/replay/${session.lectureId}`} className={buttonClasses({ size: "sm" })}>{t("learning.replay")}</Link> : null}
                  <Link href={`/materials/${session.lectureId}`} className={buttonClasses({ variant: "secondary", size: "sm" })}>{t("learning.cards")}</Link>
                  {/* Deleting is not a review action: an icon in the danger colour, behind a confirmation.
                      On a phone it sits in the row's top corner, beside the title. */}
                  <button
                    type="button"
                    onClick={() => setSelected(session)}
                    aria-label={t("library.clearNamed", { title })}
                    title={t("library.clear")}
                    className="grid size-11 shrink-0 place-items-center rounded-xl text-danger hover:bg-danger/10 max-sm:absolute max-sm:right-0 max-sm:top-2.5"
                  >
                    <Trash2 aria-hidden className="size-4" />
                  </button>
                </div>
              </td>
            </tr>;
          })}
        </tbody>
      </table>}
      <Dialog open={Boolean(selected)} onClose={() => { if (!busy) setSelected(null); }} title={t("library.confirmTitle")} description={t("library.confirmBody")}>
        <div className="flex flex-wrap justify-end gap-3"><Button variant="secondary" disabled={busy} onClick={() => setSelected(null)} data-autofocus>{t("library.cancel")}</Button><Button variant="danger" disabled={busy} onClick={() => void clear()}>{t("library.confirm")}</Button></div>
      </Dialog>
    </main>
    <SiteFooter />
  </div>;
}
