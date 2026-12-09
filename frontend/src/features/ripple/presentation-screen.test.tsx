import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PresentationScreen } from "@/features/ripple/presentation-screen";
import type { Lecture } from "@/lib/api/client";
import { getProfessorSession } from "@/lib/auth/professor";
import { I18nProvider } from "@/lib/i18n";
import { dictionaries } from "@/lib/i18n/dictionaries";
import { ThemeProvider } from "@/lib/theme";
import { apiFailure, authorizationOf, json, professorToken, signInProfessor, stubFetch } from "@/test/api-mocks";

const navigation = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => navigation }));

const lectureId = "11111111-1111-4111-8111-111111111111";
const label = (key: string) => dictionaries.en[key] ?? key;

function lecture(overrides: Partial<Lecture> = {}): Lecture {
  return {
    lecture_id: lectureId, course_id: "22222222-2222-4222-8222-222222222222", course_title: "Mechanics",
    title: "Bernoulli's principle", language: "en", status: "live", join_code: "ABC123",
    join_url: "https://daris.example/join/ABC123", offset_ms: 0, created_at: "2026-11-25T12:00:00Z",
    ...overrides,
  } as Lecture;
}

const ui = () => <I18nProvider><ThemeProvider><PresentationScreen lectureId={lectureId} /></ThemeProvider></I18nProvider>;

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem("daris.locale", "en");
  navigation.replace.mockReset();
});
afterEach(() => { vi.unstubAllGlobals(); window.localStorage.clear(); });

describe("PresentationScreen", () => {
  it("redirects to login without requesting data when there is no professor session", async () => {
    const transport = stubFetch(() => json(lecture()));
    render(ui());
    await waitFor(() => expect(navigation.replace).toHaveBeenCalledWith("/login"));
    expect(transport).not.toHaveBeenCalled();
  });

  it("shows the join code and title for a live lecture", async () => {
    signInProfessor();
    const transport = stubFetch(() => json(lecture()));
    render(ui());
    expect(await screen.findByRole("heading", { name: "Bernoulli's principle" })).toBeInTheDocument();
    expect(screen.getByText("ABC123")).toBeInTheDocument();
    expect(authorizationOf(transport.mock.calls[0])).toBe(`Bearer ${professorToken}`);
    expect(navigation.replace).not.toHaveBeenCalled();
  });

  it("moves to the summary when the lecture has ended", async () => {
    signInProfessor();
    stubFetch(() => json(lecture({ status: "ended" })));
    render(ui());
    await waitFor(() => expect(navigation.replace).toHaveBeenCalledWith(`/summary/${lectureId}`));
  });

  // Behaviour aligned in Stage 1.5: this screen used to redirect without ending the
  // stored session, unlike every other professor screen. A rejected token must not stay.
  it("ends the session and redirects to login on a server 401", async () => {
    signInProfessor();
    stubFetch(() => apiFailure(401));
    render(ui());
    await waitFor(() => expect(navigation.replace).toHaveBeenCalledWith("/login"));
    expect(getProfessorSession()).toBeNull();
  });

  it("shows an error state and keeps the session after a server failure", async () => {
    signInProfessor();
    stubFetch(() => apiFailure(500));
    render(ui());
    expect(await screen.findByText(label("errors.generic"))).toBeInTheDocument();
    expect(getProfessorSession()).not.toBeNull();
    expect(navigation.replace).not.toHaveBeenCalled();
  });
});
