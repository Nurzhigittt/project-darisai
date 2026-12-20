import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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
const courseId = "22222222-2222-4222-8222-222222222222";
const label = (key: string) => dictionaries.en[key] ?? key;

const summary: Summary = {
  lecture_id: lectureId, title: "Bernoulli's principle", course_id: courseId, course_title: "Fluid mechanics", status: "ended", language: "en", duration_ms: 90_000,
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

  it("opens with the same crumbs as the brief and links AI permissions to the course", async () => {
    signInProfessor();
    const moment = { cluster_id: "44444444-4444-4444-8444-444444444444", start_ms: 30_000, end_ms: 70_000, peak_intensity: 0.66, unique_tokens: 4 };
    stubFetch(() => json({ ...summary, duration_ms: 180_000, clusters: [moment], clarification_moments: [moment] }));
    render(ui());
    await screen.findByRole("heading", { name: summary.title });
    const crumbs = screen.getByRole("navigation", { name: label("shell.breadcrumb") });
    expect(within(crumbs).getByRole("link", { name: label("shell.nav.lectures") })).toHaveAttribute("href", "/lectures");
    // One hierarchy, Lectures / Lecture: the course is named under the title, not as a step into another section.
    expect(within(crumbs).queryByText("Fluid mechanics")).not.toBeInTheDocument();
    expect(screen.getByText("Fluid mechanics")).toBeInTheDocument();
    expect(within(crumbs).getByText(summary.title)).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: label("teaching.autonomy") })).toHaveAttribute("href", `/courses/${courseId}/autonomy`);
  });

  it("does not round a lecture shorter than a minute up to one minute", async () => {
    signInProfessor();
    stubFetch(() => json({ ...summary, duration_ms: 20_000, accepted_signals: 8, timeline: [{ minute: 0, minute_start_ms: 0, signals: 8, unique: 5 }] }));
    render(ui());
    expect(await screen.findByText(/8 signals in under a minute\./)).toBeInTheDocument();
    expect(screen.queryByText(/in 1 min/)).not.toBeInTheDocument();
  });

  it("leads with a sentence and lists moments as time ranges with the line chart", async () => {
    signInProfessor();
    const moment = { cluster_id: "44444444-4444-4444-8444-444444444444", start_ms: 30_000, end_ms: 70_000, peak_intensity: 0.66, unique_tokens: 4 };
    stubFetch(() => json({
      ...summary, duration_ms: 180_000, clusters: [moment], clarification_moments: [moment],
      timeline: [{ minute: 0, minute_start_ms: 0, signals: 3, unique: 3 }, { minute: 2, minute_start_ms: 120_000, signals: 4, unique: 2 }],
    }));
    render(ui());
    expect(await screen.findByText(/7 signals in 3 min\. Moments to explain: 1\./)).toBeInTheDocument();
    expect(screen.getByText("00:30–01:10")).toBeInTheDocument();
    expect(screen.getByText("Signalled: 4. Strength: moderate.")).toBeInTheDocument();
    expect(screen.getByRole("group", { name: /Signals by minute/ })).toBeInTheDocument();
    // The table fills the minute without a stored bucket with zero.
    const rows = screen.getAllByRole("row");
    expect(rows.map((row) => row.textContent)).toEqual(["MinuteSignalsPeople", "033", "100", "242"]);
    expect(screen.getByRole("link", { name: label("results.goRecs") })).toHaveAttribute("href", `/lectures/${lectureId}/recommendations`);
    // A moment's time range is a control: it marks its band on the chart, and pressing again clears it.
    const chip = screen.getByRole("button", { name: /00:30–01:10/ });
    expect(chip).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(chip);
    expect(chip).toHaveAttribute("aria-pressed", "true");
    expect(document.querySelector(`[data-moment-band="${moment.cluster_id}"]`)).toHaveAttribute("data-highlighted", "true");
    fireEvent.click(chip);
    expect(chip).toHaveAttribute("aria-pressed", "false");
    expect(document.querySelector(`[data-moment-band="${moment.cluster_id}"]`)).not.toHaveAttribute("data-highlighted");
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

  it("loads the summary again when Try again is pressed after a failure", async () => {
    signInProfessor();
    let calls = 0;
    stubFetch(() => (calls++ === 0 ? apiFailure(500) : json(summary)));
    render(ui());
    fireEvent.click(await screen.findByRole("button", { name: label("common.retry") }));
    expect(await screen.findByRole("heading", { level: 1, name: summary.title })).toBeInTheDocument();
    expect(navigation.refresh).not.toHaveBeenCalled();
  });
});
