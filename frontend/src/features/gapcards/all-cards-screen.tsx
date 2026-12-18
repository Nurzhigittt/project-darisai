"use client";

import { BookOpen } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { Breadcrumbs } from "@/components/shell/breadcrumbs";
import { buttonClasses } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { useI18n } from "@/lib/i18n";
import { hasValidReplayAccess } from "@/lib/storage/access";
import { getHistoryRevision, listSessions, listStoredGapCards, reviewStoredGapCard, type StoredGapCard } from "@/lib/storage/db";

import { useToast } from "@/components/ui/toast";
import { pruneDeletedLectures } from "@/lib/storage/prune";

import { CardDeck, type CardLecture } from "./card-deck";

type Snapshot = { lectures: CardLecture[]; cards: StoredGapCard[]; revisions: Map<string, number> };

/** Every lecture's cards on this device, newest lecture first, each lecture's cards in lecture order. */
async function readAll(now: number): Promise<Snapshot> {
  const sessions = (await listSessions()).sort((a, b) => b.joinedAt.localeCompare(a.joinedAt));
  const perLecture = await Promise.all(sessions.map(async (session) => ({
    session,
    revision: await getHistoryRevision(session.lectureId),
    cards: (await listStoredGapCards(session.lectureId)).sort((a, b) => a.offsetMs - b.offsetMs),
  })));
  return {
    lectures: perLecture.map(({ session }) => ({ id: session.lectureId, title: session.lecture.title, reviewOpen: hasValidReplayAccess(session, now) })),
    cards: perLecture.flatMap((entry) => entry.cards),
    revisions: new Map(perLecture.map(({ session, revision }) => [session.lectureId, revision])),
  };
}

/** All cards: the student's gaps across lectures, filtered and marked in one list. Cards are created per lecture. */
export function AllCardsScreen() {
  const { t } = useI18n();
  const { push } = useToast();
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  const active = useRef(true);

  const load = useCallback(async () => {
    const next = await readAll(Date.now());
    if (active.current) setSnapshot(next);
  }, []);

  useEffect(() => {
    active.current = true;
    void load().then(async () => {
      const removed = await pruneDeletedLectures((await listSessions()).map((session) => session.lectureId));
      if (!removed.length) return;
      for (const lecture of removed) push({ title: t("study.lib.deletedByLecturer", { title: lecture.title }), tone: "info" });
      await load();
    });
    return () => { active.current = false; };
    // Runs once per visit; a language switch must not repeat the check.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);

  async function rate(card: StoredGapCard, rating: "good" | "again"): Promise<StoredGapCard | null> {
    if (busy.current || !snapshot) return null;
    busy.current = true; setMessage(null); setError(null);
    try {
      // The revision read with the list: a lecture removed or cleared since then refuses the write.
      const updated = await reviewStoredGapCard(card.id, rating, Date.now(), snapshot.revisions.get(card.lectureId) ?? -1);
      if (!updated) {
        setError("gapcards.historyChanged");
        await load();
        return null;
      }
      setSnapshot((current) => current && { ...current, cards: current.cards.map((item) => item.id === updated.id ? updated : item) });
      setMessage("gapcards.reviewSaved");
      return updated;
    } finally {
      busy.current = false;
    }
  }

  return <div className="app-page">
    <SiteHeader current="materials" />
    <main id="main" className="container-page py-8 sm:py-10">
      <Breadcrumbs items={[{ label: t("materials.title"), href: "/materials" }, { label: t("gapcards.allTitle") }]} />
      <h1 className="mt-4 font-display text-[2rem] font-semibold tracking-tight sm:text-4xl">{t("gapcards.allTitle")}</h1>
      <p className="mt-2 text-[15px] text-muted">{t("study.cards.allHint")}</p>
      {error ? <p role="alert" className="app-panel app-panel-rose mt-4 p-5 text-sm leading-6">{t(error)}</p> : null}
      <p role="status" aria-live="polite" className="mt-2 min-h-5 text-sm font-medium">{message ? t(message) : ""}</p>
      {!snapshot ? <div role="status" aria-label={t("gapcards.loading")} className="mt-4 space-y-3"><Skeleton className="h-12 w-full" /><Skeleton className="h-16 w-full" /><Skeleton className="h-16 w-full" /></div>
        : snapshot.cards.length === 0 ? <div className="mt-4"><EmptyState
          icon={<BookOpen aria-hidden className="size-6" />}
          title={t("gapcards.emptyTitle")}
          body={t("gapcards.allEmptyBody")}
          action={<Link href="/materials" className={buttonClasses()}>{t("materials.back")}</Link>}
        /></div>
          : <div className="mt-4"><CardDeck cards={snapshot.cards} lectures={snapshot.lectures} onRate={rate} /></div>}
    </main>
    <SiteFooter />
  </div>;
}
