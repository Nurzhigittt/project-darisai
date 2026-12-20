"use client";
import { ArrowRight, Layers3, LockKeyhole, Search, Trash2 } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { Button, buttonClasses } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { RowMenu } from "@/components/ui/row-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import { formatDate, formatTime } from "@/lib/format-date";
import { useI18n } from "@/lib/i18n";
import { hasValidReplayAccess } from "@/lib/storage/access";
import { forgetLecture, listConfirmedSignals, listReplayProgress, listSessions, listStoredGapCards, type LocalSession } from "@/lib/storage/db";
import { pruneDeletedLectures } from "@/lib/storage/prune";
import { cn } from "@/lib/utils";

type Entry = { session: LocalSession; moments: number; reviewed: number; cards: number };
type Filter = "all" | "open" | "closed";

// On a phone each row stacks into a block; from `md` up it is a plain table.
const th = "px-4 py-3.5 text-left text-[13px] font-medium text-muted whitespace-nowrap";
const td = "align-middle max-md:block max-md:px-0 max-md:py-1 md:px-4 md:py-4";

/** Each lecture's marked moments (one per offset), the share already reviewed, and its saved cards. */
async function readEntries(): Promise<Entry[]> {
  const sessions = await listSessions();
  const rows = await Promise.all(sessions.map(async (session) => {
    const [signals, progress, cards] = await Promise.all([
      listConfirmedSignals(session.lectureId), listReplayProgress(session.lectureId), listStoredGapCards(session.lectureId),
    ]);
    const offsets = new Set(signals.map((signal) => signal.offsetMs));
    const reviewed = progress.filter((item) => item.completed && offsets.has(item.offsetMs)).length;
    return { session, moments: offsets.size, reviewed, cards: cards.length };
  }));
  // Newest first: the lecture just attended is the one a student comes back for.
  return rows.sort((a, b) => b.session.joinedAt.localeCompare(a.session.joinedAt));
}

/**
 * My materials: the lectures this device joined, as a working table. One row per lecture
 * with when it was, the moments marked and how many are reviewed, its cards and whether its
 * review is still open; one main action per row and the rest behind ⋯.
 */
export function LearningLibrary() {
  const { t, tn, locale } = useI18n();
  const { push } = useToast();
  const [entries, setEntries] = useState<Entry[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Entry | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [now] = useState(() => Date.now());

  useEffect(() => {
    let active = true;
    // Local rows first; the server check must never delay them.
    void readEntries().then(async (data) => {
      if (!active) return;
      setEntries(data); setLoading(false);
      const removed = await pruneDeletedLectures(data.map((entry) => entry.session.lectureId));
      if (!removed.length) return;
      for (const lecture of removed) push({ title: t("study.lib.deletedByLecturer", { title: lecture.title }), tone: "info" });
      const next = await readEntries();
      if (active) setEntries(next);
    });
    return () => { active = false; };
    // Runs once per visit; a language switch must not repeat the check.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const isOpen = useCallback((session: LocalSession) => hasValidReplayAccess(session, now), [now]);
  const counts = useMemo(() => {
    const open = entries.filter((entry) => isOpen(entry.session)).length;
    return { all: entries.length, open, closed: entries.length - open };
  }, [entries, isOpen]);
  const needle = query.trim().toLocaleLowerCase(locale);
  const visible = entries.filter(({ session }) => {
    if (filter === "open" && !isOpen(session)) return false;
    if (filter === "closed" && isOpen(session)) return false;
    if (!needle) return true;
    return `${session.lecture.title} ${session.lecture.course_title ?? ""}`.toLocaleLowerCase(locale).includes(needle);
  });
  const totalCards = entries.reduce((sum, entry) => sum + entry.cards, 0);

  async function clear() {
    if (!selected || busy) return;
    const lectureId = selected.session.lectureId;
    setBusy(true); setMessage(null);
    try {
      const removed = await forgetLecture(lectureId);
      const next = await readEntries(); setEntries(next);
      const stillListed = next.some((item) => item.session.lectureId === lectureId);
      // Success shows as a toast, visible wherever the list is scrolled; a failure stays on the page.
      if (!removed || stillListed) setMessage("library.clearFailed");
      else push({ title: t("library.cleared"), tone: "success" });
      setSelected(null);
    } catch { setMessage("library.clearFailed"); } finally { setBusy(false); }
  }

  const filters: { value: Filter; label: string }[] = [
    { value: "all", label: t("study.lib.filter.all", { count: counts.all }) },
    { value: "open", label: t("study.lib.filter.open", { count: counts.open }) },
    { value: "closed", label: t("study.lib.filter.closed", { count: counts.closed }) },
  ];

  return <div className="app-page flex flex-col">
    <SiteHeader current="materials" />
    <main id="main" className="container-page flex-1 py-8 sm:py-10">
      <div className="flex flex-wrap items-end gap-4">
        <div className="min-w-0 flex-[1_1_22rem]">
          <h1 id="materials-title" className="font-display text-[2rem] font-semibold tracking-tight sm:text-4xl">{t("materials.title")}</h1>
          {!loading && entries.length ? <p className="mt-2 flex items-center gap-2 text-[15px] text-muted">
            <LockKeyhole aria-hidden className="size-4 shrink-0" />{t("study.lib.stored", { lectures: tn("shell.count.lectures", entries.length) })}
          </p> : null}
        </div>
        {!loading && entries.length ? <div className="flex flex-wrap gap-3">
          <Link href="/materials/cards" className={buttonClasses({ variant: "secondary" })}>
            {t("study.lib.allCards")}{" "}<span className="rounded-full bg-moment-soft px-2 py-0.5 text-[13px] font-semibold tabular-nums text-moment-ink">{totalCards}</span>
          </Link>
          <Link href="/#join" className={buttonClasses()}>{t("study.lib.join")}</Link>
        </div> : null}
      </div>
      {message ? <p className="app-panel app-panel-rose mt-6 p-5 text-sm leading-6" role="alert">{t(message)}</p> : null}
      {loading ? <div className="mt-8" role="status" aria-label={t("library.loading")}>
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
      </div> : <>
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <div role="group" aria-label={t("study.lib.filter")} className="inline-flex flex-wrap gap-1 rounded-xl border border-border bg-surface p-1">
            {filters.map((item) => <button
              key={item.value}
              type="button"
              aria-pressed={filter === item.value}
              onClick={() => setFilter(item.value)}
              className="min-h-10 rounded-[9px] px-3.5 font-display text-sm font-medium tabular-nums text-muted hover:text-foreground aria-pressed:bg-primary-soft aria-pressed:text-primary"
            >{item.label}</button>)}
          </div>
          <label className="flex h-11 min-w-0 flex-[0_1_300px] items-center gap-2 rounded-xl border border-control bg-surface px-3.5 text-muted focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-primary max-sm:flex-1">
            <Search aria-hidden className="size-4 shrink-0" />
            <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("study.lib.search")} aria-label={t("study.lib.search")} className="w-full min-w-0 bg-transparent text-[15px] text-foreground outline-none placeholder:text-muted" />
          </label>
        </div>
        {visible.length === 0 ? <p className="mt-4 rounded-[18px] border border-border bg-surface px-6 py-10 text-center text-sm text-muted">{t("study.lib.noMatch")}</p>
          : <div className="mt-4 rounded-[18px] border border-border bg-surface max-md:px-4">
            <table aria-labelledby="materials-title" className="w-full border-collapse text-[15px] md:table-fixed">
              <thead className="max-md:sr-only">
                <tr className="border-b border-border">
                  <th scope="col" className={cn(th, "w-[23%]")}>{t("study.lib.col.lecture")}</th>
                  <th scope="col" className={cn(th, "w-[14%]")}>{t("study.lib.col.when")}</th>
                  <th scope="col" className={cn(th, "w-[20%]")}>{t("study.lib.col.moments")}</th>
                  <th scope="col" className={cn(th, "w-[10%] text-center md:px-1")}>{t("study.lib.col.cards")}</th>
                  <th scope="col" className={cn(th, "w-[17%]")}>{t("study.lib.col.review")}</th>
                  <th scope="col" className={cn(th, "w-[16%]")}><span className="sr-only">{t("study.lib.col.actions")}</span></th>
                </tr>
              </thead>
              <tbody>
                {visible.map((entry) => {
                  const { session, moments, reviewed, cards } = entry;
                  const open = isOpen(session);
                  const title = session.lecture.title;
                  const main = open ? `/materials/${session.lectureId}/review` : `/materials/${session.lectureId}/cards`;
                  return <tr key={session.lectureId} className="border-b border-border/70 last:border-b-0 max-md:flex max-md:flex-wrap max-md:items-center max-md:gap-x-5 max-md:py-4">
                    <th scope="row" className={cn(td, "text-left font-normal max-md:w-full")}>
                      <Link href={main} className="block truncate font-display text-base font-semibold text-foreground hover:text-primary max-md:whitespace-normal" title={title}>{title}</Link>
                      {session.lecture.course_title ? <span className="mt-0.5 block truncate text-sm text-muted">{session.lecture.course_title}</span> : null}
                    </th>
                    <td className={cn(td, "tabular-nums max-md:w-full")}>
                      <time dateTime={session.joinedAt} className="max-md:text-sm max-md:text-muted">
                        <span className="block max-md:inline">{formatDate(session.joinedAt, locale, { year: true })}</span>
                        <span className="mt-0.5 block text-sm text-muted max-md:ml-1.5 max-md:mt-0 max-md:inline">{formatTime(session.joinedAt, locale)}</span>
                      </time>
                    </td>
                    <td className={td}>
                      {moments ? <>
                        <span className="block"><b className="font-semibold">{tn("study.moments", moments)}</b></span>
                        <span className="mt-1.5 flex items-center gap-2">
                          <span aria-hidden className="h-1.5 w-[72px] shrink-0 overflow-hidden rounded-full bg-neutral-soft">
                            <span className="block h-full rounded-full bg-primary" style={{ width: `${Math.round((100 * Math.min(reviewed, moments)) / moments)}%` }} />
                          </span>
                          <span className="min-w-0 text-[13px] text-muted">{t("study.lib.reviewed", { done: Math.min(reviewed, moments), total: moments })}</span>
                        </span>
                      </> : <span className="text-muted"><span aria-hidden>—</span><span className="sr-only">{tn("study.moments", 0)}</span></span>}
                    </td>
                    <td className={cn(td, "tabular-nums md:text-center")}>
                      <span className="text-muted md:sr-only">{t("study.lib.col.cards")} </span>{cards}
                    </td>
                    <td className={td}>
                      {open ? <>
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-good-soft px-2.5 py-1 text-[13px] font-semibold text-good-ink">
                          <span aria-hidden className="size-[7px] rounded-full bg-good" />{t("study.lib.open")}
                        </span>
                        <span className="mt-1.5 block text-[13px] text-muted max-md:ml-2 max-md:mt-0 max-md:inline">{t("study.lib.until", { date: formatDate(session.replayTokenExpiresAt, locale, { time: true }) })}</span>
                      </> : <span className="inline-flex rounded-full bg-neutral-soft px-2.5 py-1 text-[13px] font-semibold text-muted-strong">{t("study.lib.closed")}</span>}
                    </td>
                    <td className={cn(td, "max-md:w-full max-md:pt-3")}>
                      <div className="flex items-center gap-1.5 md:justify-end">
                        <Link
                          href={main}
                          aria-label={t(open ? "study.lib.reviewNamed" : "study.lib.openNamed", { title })}
                          className={cn(buttonClasses({ variant: open ? "primary" : "secondary", size: "sm" }), "w-28 justify-center max-md:flex-1")}
                        >{t(open ? "study.lib.reviewAction" : "study.lib.openAction")}</Link>
                        <RowMenu
                          label={t("study.lib.more", { title })}
                          items={[
                            { label: t("study.lib.lectureCards"), href: `/materials/${session.lectureId}/cards` },
                            { label: t("study.lib.remove"), tone: "danger", onSelect: () => setSelected(entry) },
                          ]}
                        />
                      </div>
                    </td>
                  </tr>;
                })}
              </tbody>
            </table>
          </div>}
      </>}
      <Dialog
        open={Boolean(selected)}
        onClose={() => { if (!busy) setSelected(null); }}
        title={t("study.del.title")}
        description={t("study.del.body")}
        closeLabel={t("library.cancel")}
        icon={<Trash2 className="size-[22px]" />}
        className="w-[min(92vw,460px)] rounded-3xl"
      >
        {selected ? <div className="rounded-[14px] border border-border/70 bg-background px-4 py-3.5">
          <p className="break-words font-display text-base font-semibold">{selected.session.lecture.title}</p>
          <p className="mt-1 text-sm text-muted">
            {formatDate(selected.session.joinedAt, locale, { year: true, time: true })}
            {selected.session.lecture.course_title ? ` · ${selected.session.lecture.course_title}` : ""}
          </p>
          <p className="sr-only">{t("study.del.what")}</p>
          <ul className="mt-2.5 flex flex-wrap gap-1.5 text-[13px] text-muted-strong">
            {(["study.del.signals", "study.del.reviews", "study.del.cards"] as const).map((key) => <li key={key} className="rounded-full border border-border/70 bg-surface px-2.5 py-0.5">{t(key)}</li>)}
          </ul>
        </div> : null}
        <div className="mt-5 grid grid-cols-2 gap-2.5">
          <Button variant="secondary" size="lg" disabled={busy} onClick={() => setSelected(null)} data-autofocus>{t("study.del.keep")}</Button>
          <Button variant="danger" size="lg" disabled={busy} onClick={() => void clear()}>{t("study.del.confirm")}</Button>
        </div>
      </Dialog>
    </main>
    <SiteFooter />
  </div>;
}
