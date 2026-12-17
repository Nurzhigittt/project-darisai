"use client";

import { ArrowLeft, BookOpen } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { buttonClasses } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { useI18n } from "@/lib/i18n";
import { hasValidReplayAccess } from "@/lib/storage/access";
import { getHistoryRevision, listSessions, listStoredGapCards, reviewStoredGapCard, type StoredGapCard } from "@/lib/storage/db";

import { GapCardList, type CardLecture } from "./card-list";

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
    void load();
    return () => { active.current = false; };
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
    <main id="main" className="container-page max-w-4xl py-8 sm:py-10">
      <Link href="/materials" className="inline-flex min-h-11 items-center gap-2 rounded-lg text-sm font-semibold text-muted hover:text-foreground"><ArrowLeft aria-hidden className="size-4" />{t("materials.back")}</Link>
      <h1 className="mt-3 border-b border-border pb-4 font-display text-2xl font-semibold tracking-tight sm:text-[1.75rem]">{t("gapcards.allTitle")}</h1>
      {error ? <p role="alert" className="app-panel app-panel-rose mt-4 p-5 text-sm leading-6">{t(error)}</p> : null}
      <p role="status" aria-live="polite" className="mt-2 min-h-5 text-sm font-medium">{message ? t(message) : ""}</p>
      {!snapshot ? <div role="status" aria-label={t("gapcards.loading")} className="mt-4 space-y-3"><Skeleton className="h-12 w-full" /><Skeleton className="h-16 w-full" /><Skeleton className="h-16 w-full" /></div>
        : snapshot.cards.length === 0 ? <div className="mt-4"><EmptyState
          icon={<BookOpen aria-hidden className="size-6" />}
          title={t("gapcards.emptyTitle")}
          body={t("gapcards.allEmptyBody")}
          action={<Link href="/materials" className={buttonClasses()}>{t("materials.back")}</Link>}
        /></div>
          : <div className="mt-4"><GapCardList cards={snapshot.cards} lectures={snapshot.lectures} onRate={rate} /></div>}
    </main>
    <SiteFooter />
  </div>;
}
