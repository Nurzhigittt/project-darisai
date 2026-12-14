import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LectureSummaryScreen } from "@/features/analytics/lecture-summary-screen";
import type { Summary } from "@/lib/api/client";
import { getProfessorSession } from "@/lib/auth/professor";
import { I18nProvider } from "@/lib/i18n";
import { dictionaries } from "@/lib/i18n/dictionaries";
import { ThemeProvider } from "@/lib/theme";
import { apiFailure, authorizationOf, json, professorToken, signInProfessor, stubFetch } from "@/test/api-mocks";

const navigation = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => navigation }));

const lectureId = "11111111-1111-4111-8111-111111111111";
const label = (key: string) => dictionaries.en[key] ?? key;

const summary: Summary = {
  lecture_id: lectureId, title: "Bernoulli's principle", status: "ended", language: "en", duration_ms: 90_000,
  accepted_signals: 7, unique_participants: 5, peak_active_participants: 5, clusters: [], timeline: [],
  clarification_moments: [], generated_at: "2026-11-25T12:00:00Z", interpretation_note: "Observed events only.",
};

const ui = () => <I18nProvider><ThemeProvider><LectureSummaryScreen lectureId={lectureId} /></ThemeProvider></I18nProvider>;

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem("daris.locale", "en");
  navigation.replace.mockReset();
  navigation.push.mockReset();
});
afterEach(() => { vi.unstubAllGlobals(); window.localStorage.clear(); });

describe("LectureSummaryScreen", () => {
  it("redirects to login without requesting data when there is no professor session", async () => {
    const transport = stubFetch(() => json(summary));
    render(ui());
    await waitFor(() => expect(navigation.replace).toHaveBeenCalledWith("/login"));
    expect(transport).not.toHaveBeenCalled();
  });

  it("loads the summary for the signed-in professor", async () => {
    signInProfessor();
    const transport = stubFetch(() => json(summary));
    render(ui());
    expect(await screen.findByRole("heading", { name: summary.title })).toBeInTheDocument();
    expect(screen.getByTestId("accepted-signals")).toHaveTextContent("7");
    expect(transport).toHaveBeenCalledTimes(1);
    expect(new URL(String(transport.mock.calls[0]?.[0])).pathname).toBe(`/api/v1/lectures/${lectureId}/summary`);
    expect(authorizationOf(transport.mock.calls[0])).toBe(`Bearer ${professorToken}`);
    expect(navigation.replace).not.toHaveBeenCalled();
  });

  it("leads with a sentence and lists moments as time ranges with the line chart", async () => {
    signInProfessor();
    const moment = { cluster_id: "44444444-4444-4444-8444-444444444444", start_ms: 30_000, end_ms: 70_000, peak_intensity: 0.66, unique_tokens: 4 };
    stubFetch(() => json({
      ...summary, duration_ms: 180_000, clusters: [moment], clarification_moments: [moment],
      timeline: [{ minute: 0, minute_start_ms: 0, signals: 3, unique: 3 }, { minute: 2, minute_start_ms: 120_000, signals: 4, unique: 2 }],
    }));
    render(ui());
    expect(await screen.findByText(/7 signals in 3 min\. Moments that may need an explanation: 1\./)).toBeInTheDocument();
    expect(screen.getByText("00:30–01:10")).toBeInTheDocument();
    expect(screen.getByText("Signalled: 4. Peak: 66%.")).toBeInTheDocument();
    expect(screen.getByRole("group", { name: /Signals by minute/ })).toBeInTheDocument();
    // The table fills the minute without a stored bucket with zero.
    const rows = screen.getAllByRole("row");
    expect(rows.map((row) => row.textContent)).toEqual(["MinuteSignalsPeople", "033", "100", "242"]);
    expect(screen.getByRole("link", { name: label("results.goRecs") })).toHaveAttribute("href", `/brief/${lectureId}`);
  });

  it("does not read a small room as understanding", async () => {
    signInProfessor();
    stubFetch(() => json({ ...summary, peak_active_participants: 2 }));
    render(ui());
    expect(await screen.findByText(label("results.fewBody"))).toBeInTheDocument();
    expect(screen.queryByText(label("results.noMoments"))).not.toBeInTheDocument();
  });

  it("clears the session and redirects to login on a server 401", async () => {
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
