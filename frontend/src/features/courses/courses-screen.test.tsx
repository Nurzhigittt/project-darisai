import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CourseScreen } from "@/features/courses/course-screen";
import { CoursesScreen } from "@/features/courses/courses-screen";
import { ToastProvider } from "@/components/ui/toast";
import type { Course, Lecture } from "@/lib/api/client";
import { getProfessorSession } from "@/lib/auth/professor";
import { I18nProvider } from "@/lib/i18n";
import { dictionaries } from "@/lib/i18n/dictionaries";
import { ThemeProvider } from "@/lib/theme";
import { apiFailure, authorizationOf, json, professorToken, signInProfessor, stubFetch } from "@/test/api-mocks";

const navigation = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => navigation }));

const label = (key: string) => dictionaries.en[key] ?? key;
const physics = "22222222-2222-4222-8222-222222222222";
const empty = "33333333-3333-4333-8333-333333333333";
const courses: Course[] = [
  { id: physics, title: "Mechanics", created_at: "2026-11-01T12:00:00Z" },
  { id: empty, title: "Optics", created_at: "2026-11-02T12:00:00Z" },
];
const lecture = (id: string, title: string, extra: Partial<Lecture> = {}) => ({
  lecture_id: id, course_id: physics, course_title: "Mechanics", title, language: "en", status: "ended",
  join_code: "ABC123", join_url: "https://daris.example/join/ABC123", offset_ms: 2_700_000, accepted_signals: 12,
  unique_participants: 6, started_at: "2026-11-25T10:00:00Z", ended_at: null, created_at: "2026-11-25T09:00:00Z", ...extra,
}) as unknown as Lecture;
const lectures = [
  lecture("11111111-1111-4111-8111-111111111111", "Bernoulli's principle"),
  lecture("44444444-4444-4444-8444-444444444444", "Pascal's law", { status: "scheduled", accepted_signals: 0, unique_participants: null }),
];

const wrap = (node: React.ReactNode) => render(<I18nProvider><ThemeProvider><ToastProvider>{node}</ToastProvider></ThemeProvider></I18nProvider>);

function api(status?: number) {
  return stubFetch((url) => {
    if (status) return apiFailure(status);
    if (url.pathname === "/api/v1/courses") return json(courses);
    if (url.pathname === "/api/v1/lectures") return json(lectures);
    return apiFailure(404);
  });
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("daris.locale", "en");
  navigation.replace.mockReset();
  navigation.push.mockReset();
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
    configurable: true, value: function (this: HTMLDialogElement) { this.setAttribute("open", ""); },
  });
  Object.defineProperty(HTMLDialogElement.prototype, "close", {
    configurable: true, value: function (this: HTMLDialogElement) { this.removeAttribute("open"); this.dispatchEvent(new Event("close")); },
  });
});
afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });

describe("CoursesScreen", () => {
  it("redirects to login without a session", async () => {
    const transport = api();
    wrap(<CoursesScreen />);
    await waitFor(() => expect(navigation.replace).toHaveBeenCalledWith("/login"));
    expect(transport).not.toHaveBeenCalled();
  });

  it("lists every course with its lecture count and latest lecture", async () => {
    signInProfessor();
    const transport = api();
    wrap(<CoursesScreen />);
    const row = (await screen.findByRole("link", { name: "Mechanics" })).closest("tr")!;
    expect(within(row).getAllByText("2 lectures").length).toBeGreaterThan(0);
    expect(within(row).getByText(/Bernoulli's principle/)).toBeInTheDocument();
    const optics = screen.getByRole("link", { name: "Optics" }).closest("tr")!;
    expect(within(optics).getByText(label("courses.noLectures"))).toBeInTheDocument();
    for (const call of transport.mock.calls) expect(authorizationOf(call)).toBe(`Bearer ${professorToken}`);
  });

  it("expires the session on a 401", async () => {
    signInProfessor();
    api(401);
    wrap(<CoursesScreen />);
    await waitFor(() => expect(navigation.replace).toHaveBeenCalledWith("/login"));
    expect(getProfessorSession()).toBeNull();
  });
});

describe("CoursesScreen first use", () => {
  it("creates the first course and opens it", async () => {
    signInProfessor();
    const created = { id: "66666666-6666-4666-8666-666666666666", title: "Optics", created_at: "2026-12-01T12:00:00Z" };
    stubFetch((url, init) => {
      if (url.pathname === "/api/v1/courses" && init.method === "POST") return json(created, 201);
      if (url.pathname === "/api/v1/courses") return json([]);
      if (url.pathname === "/api/v1/lectures") return json([]);
      return apiFailure(404);
    });
    wrap(<CoursesScreen />);
    expect(await screen.findByRole("heading", { name: label("courses.empty") })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: label("lectures.newCourse") }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByRole("textbox", { name: label("lectures.courseName") }), { target: { value: "Optics" } });
    fireEvent.click(within(dialog).getByRole("button", { name: label("lectures.createCourse") }));
    await waitFor(() => expect(navigation.push).toHaveBeenCalledWith(`/courses/${created.id}`));
  });
});

describe("new course dialog", () => {
  it("says why an empty course name is not accepted instead of doing nothing", async () => {
    signInProfessor();
    const transport = api();
    wrap(<CoursesScreen />);
    fireEvent.click(await screen.findByRole("button", { name: label("lectures.newCourse") }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: label("lectures.createCourse") }));
    expect(await within(dialog).findByText(label("form.minTwo"))).toBeInTheDocument();
    expect(transport.mock.calls.some(([, init]) => (init as RequestInit | undefined)?.method === "POST")).toBe(false);
  });
});

describe("CourseScreen", () => {
  it("shows the course's lectures with results and the history tab", async () => {
    signInProfessor();
    api();
    wrap(<CourseScreen courseId={physics} />);
    expect(await screen.findByRole("heading", { level: 1, name: "Mechanics" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: label("course.tabs.history") })).toHaveAttribute("href", `/courses/${physics}/memory`);
    const tabs = screen.getByRole("navigation", { name: label("course.tabs.label") });
    expect(within(tabs).getByRole("link", { name: label("course.tabs.lectures") })).toHaveAttribute("aria-current", "page");
    expect(screen.getByText(/45 min · 12 signals/)).toBeInTheDocument();
    expect(screen.getByText(label("lectures.notStarted"))).toBeInTheDocument();
  });

  it("starts the first lecture of an empty course from the course page, with the course chosen", async () => {
    signInProfessor();
    const created = "55555555-5555-4555-8555-555555555555";
    const transport = stubFetch((url, init) => {
      if (url.pathname === "/api/v1/courses") return json(courses);
      if (url.pathname === "/api/v1/lectures" && init.method === "POST") return json({ ...lectures[0], lecture_id: created, course_id: empty }, 201);
      if (url.pathname === "/api/v1/lectures") return json(lectures);
      return apiFailure(404);
    });
    wrap(<CourseScreen courseId={empty} />);
    expect(await screen.findByRole("heading", { name: label("courses.noLectures") })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: label("prof.home.new") }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("combobox", { name: label("prof.home.course") })).toHaveValue(empty);
    fireEvent.change(within(dialog).getByRole("textbox", { name: label("prof.home.lectureTitle") }), { target: { value: "Refraction" } });
    fireEvent.click(within(dialog).getByRole("button", { name: label("prof.home.create") }));
    await waitFor(() => expect(navigation.push).toHaveBeenCalledWith(`/lectures/${created}/live`));
    const post = transport.mock.calls.find(([, init]) => init?.method === "POST");
    expect(JSON.parse(String(post?.[1]?.body))).toMatchObject({ course_id: empty, title: "Refraction" });
  });

  it("says when the course does not exist", async () => {
    signInProfessor();
    api();
    wrap(<CourseScreen courseId="99999999-9999-4999-8999-999999999999" />);
    expect(await screen.findByText(label("courses.notFound"))).toBeInTheDocument();
  });
});

describe("CourseScreen new lecture", () => {
  it("preselects the groups of the course's last lecture", async () => {
    signInProfessor();
    const group = { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1", label: "IS-21" };
    stubFetch((url) => {
      if (url.pathname === "/api/v1/courses") return json(courses);
      if (url.pathname === "/api/v1/groups") return json([{ ...group, lecture_count: 1, created_at: "2026-11-01T12:00:00Z" }]);
      if (url.pathname === "/api/v1/lectures") return json([{ ...lectures[0], groups: [group] }]);
      return apiFailure(404);
    });
    wrap(<CourseScreen courseId={physics} />);
    fireEvent.click(await screen.findByRole("button", { name: label("prof.home.new") }));
    const chip = await within(screen.getByRole("dialog")).findByRole("button", { name: "IS-21" });
    await waitFor(() => expect(chip).toHaveAttribute("aria-pressed", "true"));
  });
});
