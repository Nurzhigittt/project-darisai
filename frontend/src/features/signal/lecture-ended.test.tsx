import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { I18nProvider } from "@/lib/i18n";
import { dictionaries } from "@/lib/i18n/dictionaries";
import type { LocalSession } from "@/lib/storage/db";
import { ThemeProvider } from "@/lib/theme";

import { LectureEnded, type OrbOrigin } from "./lecture-ended";

const label = (key: string) => dictionaries.en[key] ?? key;
const now = Date.parse("2026-12-18T12:00:00Z");

function session(expiresInMs: number): LocalSession {
  return {
    lectureId: "lec", joinCode: "ABC123", signalToken: "s", replayToken: "r",
    lecture: { id: "lec", title: "Mechanics", course_title: "Physics", status: "ended", language: "en" },
    wsUrl: "ws://localhost/ws", joinedAt: "2026-12-18T10:00:00Z", signalTokenExpiresAt: "2026-12-18T11:00:00Z",
    replayTokenExpiresAt: new Date(now + expiresInMs).toISOString(), nextSeq: 1, cooldownUntil: 0,
  };
}

function view(props: { expires?: number; moments?: number; origin?: OrbOrigin | null }) {
  return render(<I18nProvider><ThemeProvider>
    <LectureEnded lectureId="lec" session={session(props.expires ?? 35 * 3_600_000)} moments={props.moments ?? 3} origin={props.origin ?? null} />
  </ThemeProvider></I18nProvider>);
}

function motion(reduce: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: reduce && query.includes("reduce"), media: query, addEventListener() {}, removeEventListener() {} }));
}

beforeEach(() => { localStorage.setItem("daris.locale", "en"); vi.spyOn(Date, "now").mockReturnValue(now); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); localStorage.clear(); });

describe("LectureEnded", () => {
  it("says how many moments were marked, until when the review is open, and offers one way on", () => {
    view({});
    expect(screen.getByRole("heading", { name: "You marked 3 moments" })).toBeInTheDocument();
    expect(screen.getByText(label("study.ended.until"))).toBeInTheDocument();
    expect(screen.getByText("1 d 11 h left")).toBeInTheDocument();
    expect(screen.getByText(label("study.ended.after"))).toBeInTheDocument();
    expect(screen.getAllByRole("link")).toHaveLength(1);
    expect(screen.getByRole("link", { name: label("study.ended.cta") })).toHaveAttribute("href", "/materials/lec/review");
  });

  it("counts hours and minutes on the last day", () => {
    view({ expires: 2 * 3_600_000 + 5 * 60_000 });
    expect(screen.getByText("2 h 5 min left")).toBeInTheDocument();
  });

  it("leads to My materials when nothing was marked or the review has closed", () => {
    const first = view({ moments: 0 });
    expect(screen.getByRole("heading", { name: label("study.ended.none") })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: label("study.ended.materials") })).toHaveAttribute("href", "/materials");
    first.unmount();
    view({ expires: -1000 });
    expect(screen.getByRole("heading", { name: label("study.ended.closed") })).toBeInTheDocument();
    expect(screen.queryByText(label("study.ended.until"))).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: label("study.ended.materials") })).toHaveAttribute("href", "/materials");
  });

  it("grows out of the signal button: the orb starts where the button stood and settles into the panel", () => {
    motion(false);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    view({ origin: { x: 400, y: 600, size: 286 } });
    const orb = screen.getByRole("img", { name: label("study.ended.badge") }).parentElement!;
    expect(orb.style.transform).toMatch(/^translate\(.+\) scale\(3\.25\)$/);
    expect(screen.getByRole("heading", { name: "You marked 3 moments" }).parentElement).toHaveStyle({ opacity: "0" });
    act(() => { vi.advanceTimersByTime(1000); });
    expect(orb.style.transform).toBe("none");
    expect(screen.getByRole("heading", { name: "You marked 3 moments" }).parentElement).toHaveStyle({ opacity: "1" });
  });

  it("simply appears under reduced motion", () => {
    motion(true);
    view({ origin: { x: 400, y: 600, size: 286 } });
    const orb = screen.getByRole("img", { name: label("study.ended.badge") }).parentElement!;
    expect(orb.style.transform).toBe("none");
    expect(orb.style.transition).toBe("none");
    expect(screen.getByRole("heading", { name: "You marked 3 moments" }).parentElement).toHaveStyle({ opacity: "1" });
  });
});
