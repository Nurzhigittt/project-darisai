import type { StoredGapCard } from "@/lib/storage/db";

/** "review": waiting for the student now. "done": marked Got it and not back yet. */
export type CardStatus = "review" | "done";

/**
 * A card's place in the student's list, read from its local Leitner review. "Review again"
 * keeps a card in To review even during its short wait; any other rating counts as Got it
 * until the schedule brings the card back.
 */
export function cardStatus(card: Pick<StoredGapCard, "review">, now: number): CardStatus {
  const review = card.review;
  if (!review || review.lastRating === "again") return "review";
  const due = Date.parse(review.dueAt);
  return Number.isFinite(due) && due > now ? "done" : "review";
}
