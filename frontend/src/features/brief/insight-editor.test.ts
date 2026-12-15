import { describe, expect, it } from "vitest";

import { readingSeconds } from "@/features/brief/insight-editor";

describe("readingSeconds", () => {
  it("counts the card's words instead of asking the author", () => {
    const words = (count: number) => Array.from({ length: count }, () => "word").join(" ");
    expect(readingSeconds({ headline: "Short", read_time_sec: 1, concepts: [], task: null })).toBe(10);
    expect(readingSeconds({ headline: words(35), read_time_sec: 1, concepts: [{ title: words(10), detail: words(60) }], task: null })).toBe(30);
    expect(readingSeconds({ headline: words(400), read_time_sec: 1, concepts: [], task: { title: "", instructions: "", duration_minutes: null } })).toBe(60);
  });
});
