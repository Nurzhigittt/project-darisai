import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ProfessorHomeScreen } from "@/features/professor/professor-home-screen";
import type { Course, Lecture } from "@/lib/api/client";
import { getProfessorSession } from "@/lib/auth/professor";
import { ToastProvider } from "@/components/ui/toast";
import { I18nProvider } from "@/lib/i18n";
import { dictionaries } from "@/lib/i18n/dictionaries";
import { ThemeProvider } from "@/lib/theme";
import { apiFailure, authorizationOf, json, professorToken, signInProfessor, stubFetch } from "@/test/api-mocks";

const navigation = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => navigation }));

const label = (key: string) => dictionaries.en[key] ?? key;
const courseId = "22222222-2222-4222-8222-222222222222";
const lectureId = "11111111-1111-4111-8111-111111111111";
const courses: Course[] = [{ id: courseId, title: "Mechanics", created_at: "2026-11-01T12:00:00Z" }];
const lectures = [{
  lecture_id: lectureId, course_id: courseId, course_title: "Mechanics", title: "Bernoulli's principle", language: "en",
  status: "ended", join_code: "ABC123", join_url: "https://daris.example/join/ABC123", offset_ms: 90_000,
  created_at: "2026-11-25T12:00:00Z",
}] as unknown as Lecture[];

const ui = () => <I18nProvider><ThemeProvider><ToastProvider><ProfessorHomeScreen /></ToastProvider></ThemeProvider></I18nProvider>;

function api(overrides?: (url: URL, init: RequestInit) => Response | undefined) {
  return stubFetch((url, init) => {
    const custom = overrides?.(url, init);
    if (custom) return custom;
    if (url.pathname === "/api/v1/courses") return json(courses);
    if (url.pathname === "/api/v1/lectures" && (init.method ?? "GET") === "GET") return json(lectures);
    return apiFailure(404);
  });
}

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem("daris.locale", "en");
  navigation.replace.mockReset();
  navigation.push.mockReset();
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
    configurable: true, value: function (this: HTMLDialogElement) { this.setAttribute("open", ""); },
  });
  Object.defineProperty(HTMLDialogElement.prototype, "close", {
    configurable: true, value: function (this: HTMLDialogElement) { this.removeAttribute("open"); this.dispatchEvent(new Event("close")); },
  });
});
afterEach(() => { vi.unstubAllGlobals(); window.localStorage.clear(); });

describe("ProfessorHomeScreen", () => {
  it("redirects to login without requesting data when there is no professor session", async () => {
    const transport = api();
    render(ui());
    await waitFor(() => expect(navigation.replace).toHaveBeenCalledWith("/login"));
    expect(transport).not.toHaveBeenCalled();
  });

  it("lists the professor's lectures using authorized requests", async () => {
    signInProfessor();
    const transport = api();
    render(ui());
    expect(await screen.findByText("Bernoulli's principle")).toBeInTheDocument();
    expect(transport).toHaveBeenCalledTimes(2);
    for (const call of transport.mock.calls) expect(authorizationOf(call)).toBe(`Bearer ${professorToken}`);
    expect(navigation.replace).not.toHaveBeenCalled();
  });

  it("clears the session and redirects to login when loading returns 401", async () => {
    signInProfessor();
    api(() => apiFailure(401));
    render(ui());
    await waitFor(() => expect(navigation.replace).toHaveBeenCalledWith("/login"));
    expect(getProfessorSession()).toBeNull();
  });

  it("clears the session and goes to the landing page on sign out", async () => {
    signInProfessor();
    api();
    render(ui());
    await screen.findByText("Bernoulli's principle");
    fireEvent.click(screen.getByRole("button", { name: label("shell.account.menu") }));
    fireEvent.click(screen.getByRole("menuitem", { name: label("shell.account.signOut") }));
    expect(getProfessorSession()).toBeNull();
    expect(navigation.replace).toHaveBeenCalledWith("/");
  });

  it("shows the result of an ended lecture and links its course", async () => {
    signInProfessor();
    api((url) => url.pathname === "/api/v1/lectures" ? json([{ ...lectures[0], accepted_signals: 7, unique_participants: 4 }]) : undefined);
    render(ui());
    expect(await screen.findByText(/2 min · 7 signals/)).toBeInTheDocument();
    expect(screen.getByText("People who signalled: 4")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: label("lectures.openResults") })).toHaveAttribute("href", `/summary/${lectureId}`);
    expect(screen.getByRole("link", { name: /Mechanics/ })).toHaveAttribute("href", `/courses/${courseId}`);
  });

  it("does not read silence as understanding", async () => {
    signInProfessor();
    api((url) => url.pathname === "/api/v1/lectures" ? json([{ ...lectures[0], accepted_signals: 0, unique_participants: 0 }]) : undefined);
    render(ui());
    expect(await screen.findByText(label("lectures.quiet"))).toBeInTheDocument();
  });

  it("offers the first steps and course creation when there are no courses", async () => {
    signInProfessor();
    api((url) => url.pathname === "/api/v1/courses" ? json([]) : url.pathname === "/api/v1/lectures" ? json([]) : undefined);
    render(ui());
    expect(await screen.findByRole("heading", { name: label("lectures.emptyTitle") })).toBeInTheDocument();
    expect(screen.getByLabelText(label("lectures.courseName"))).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: label("prof.home.new") })).not.toBeInTheDocument();
  });

  it("creates a lecture and opens the live screen", async () => {
    signInProfessor();
    api((url, init) => url.pathname === "/api/v1/lectures" && init.method === "POST" ? json({ ...lectures[0], lecture_id: "33333333-3333-4333-8333-333333333333" }, 201) : undefined);
    render(ui());
    await screen.findByText("Bernoulli's principle");
    fireEvent.click(screen.getByRole("button", { name: label("prof.home.new") }));
    fireEvent.change(screen.getByLabelText(label("prof.home.lectureTitle")), { target: { value: "Pascal's law" } });
    fireEvent.click(screen.getByRole("button", { name: new RegExp(label("prof.home.create")) }));
    await waitFor(() => expect(navigation.push).toHaveBeenCalledWith("/p/33333333-3333-4333-8333-333333333333"));
  });

  it("clears the session and redirects to login when creating a lecture returns 401", async () => {
    signInProfessor();
    api((url, init) => url.pathname === "/api/v1/lectures" && init.method === "POST" ? apiFailure(401) : undefined);
    render(ui());
    await screen.findByText("Bernoulli's principle");
    fireEvent.click(screen.getByRole("button", { name: label("prof.home.new") }));
    fireEvent.change(screen.getByLabelText(label("prof.home.lectureTitle")), { target: { value: "Pascal's law" } });
    fireEvent.click(screen.getByRole("button", { name: new RegExp(label("prof.home.create")) }));
    await waitFor(() => expect(navigation.replace).toHaveBeenCalledWith("/login"));
    expect(getProfessorSession()).toBeNull();
  });
});
