import { describe, expect, it } from "vitest";

import { cardStatus } from "@/features/gapcards/card-status";
import type { GapCardReview } from "@/lib/storage/db";

const now = Date.parse("2026-12-18T12:00:00Z");
const review = (lastRating: GapCardReview["lastRating"], dueAt: string): { review: GapCardReview } => ({
  review: { box: 1, reviewCount: 1, lastRating, reviewedAt: "2026-12-18T11:00:00Z", dueAt },
});

describe("cardStatus", () => {
  it("puts a card that was never rated in To review", () => {
    expect(cardStatus({}, now)).toBe("review");
  });

  it("keeps a card marked Review again in To review even before it is due", () => {
    expect(cardStatus(review("again", "2026-12-18T12:10:00Z"), now)).toBe("review");
  });

  it("counts a card marked Got it as done until its return date", () => {
    expect(cardStatus(review("good", "2026-12-19T12:00:00Z"), now)).toBe("done");
  });

  it("brings a Got it card back to To review once its date has passed", () => {
    expect(cardStatus(review("good", "2026-12-17T12:00:00Z"), now)).toBe("review");
  });

  it("reads older hard and easy ratings with a future date as done", () => {
    expect(cardStatus(review("hard", "2026-12-19T12:00:00Z"), now)).toBe("done");
    expect(cardStatus(review("easy", "2027-01-18T12:00:00Z"), now)).toBe("done");
  });

  it("treats an unreadable return date as due", () => {
    expect(cardStatus(review("good", "not a date"), now)).toBe("review");
  });
});
