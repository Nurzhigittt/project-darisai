import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AutonomyRedirect } from "@/features/autonomy/autonomy-redirect";
import { saveProfessorSession } from "@/lib/auth/professor";
import { I18nProvider } from "@/lib/i18n";
import { dictionaries } from "@/lib/i18n/dictionaries";
import { ThemeProvider } from "@/lib/theme";

const navigation = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => navigation, usePathname: () => "/settings/autonomy/x" }));

const lectureId = "11111111-1111-4111-8111-111111111111";
const courseId = "22222222-2222-4222-8222-222222222222";
const label = (key: string) => dictionaries.en[key] ?? key;

function respond(status: number, body: unknown) {
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async () => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })));
}

function view() {
  return <I18nProvider><ThemeProvider><AutonomyRedirect lectureId={lectureId} /></ThemeProvider></I18nProvider>;
}

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem("daris.locale", "en");
  navigation.replace.mockReset();
  saveProfessorSession({ accessToken: "test-redirect-token", professorId: "professor-fixture", name: "Test Professor", expiresAt: Math.floor(Date.now() / 1000) + 3600 });
});
afterEach(() => vi.unstubAllGlobals());

describe("AutonomyRedirect", () => {
  it("moves the old lecture URL to the course's AI permissions", async () => {
    respond(200, { lecture_id: lectureId, course_id: courseId, course_title: "Mechanics", title: "Forces", language: "en", status: "ended", join_code: "ABC123", join_url: "http://localhost:3000/join/ABC123", started_at: null, ended_at: null, offset_ms: 0, accepted_signals: 0, unique_participants: 0, created_at: "2026-11-26T09:00:00Z" });
    render(view());
    expect(screen.getByRole("status")).toHaveTextContent(label("autonomy.redirecting"));
    await waitFor(() => expect(navigation.replace).toHaveBeenCalledWith(`/courses/${courseId}/autonomy`));
  });

  it("says the lecture is unavailable instead of redirecting when it cannot be read", async () => {
    respond(404, { error: { code: "NOT_FOUND", message: "Not found" } });
    render(view());
    expect(await screen.findByRole("heading", { level: 1, name: label("autonomy.errorTitle") })).toBeInTheDocument();
    expect(navigation.replace).not.toHaveBeenCalled();
  });
});
