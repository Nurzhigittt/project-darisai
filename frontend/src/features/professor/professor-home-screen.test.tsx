import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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
    if (url.pathname === "/api/v1/groups" && (init.method ?? "GET") === "GET") return json([]);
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
    expect(transport).toHaveBeenCalledTimes(3);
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
    expect(screen.getByRole("link", { name: /^Mechanics/ })).toHaveAttribute("href", `/courses/${courseId}`);
  });

  it.each([
    ["live", "lectures.liveNow", true],
    ["paused", "lecture.paused", false],
  ] as const)("marks a %s lecture without implying activity it does not have", async (status, key, pulses) => {
    signInProfessor();
    api((url) => url.pathname === "/api/v1/lectures" ? json([{ ...lectures[0], status }]) : undefined);
    const { container } = render(ui());
    await screen.findByRole("region", { name: label(key) });
    const marker = container.querySelector("#live-now");
    expect(marker).toHaveAttribute("data-live-state", status);
    expect(marker).toHaveTextContent(label(key));
    expect(marker?.querySelector("[class*='animate-pulse']") !== null).toBe(pulses);
  });

  it("finds a lecture by name or course once the list is long", async () => {
    signInProfessor();
    const optics = "77777777-7777-4777-8777-777777777777";
    const many = Array.from({ length: 7 }, (_, index) => ({
      ...lectures[0],
      lecture_id: `00000000-0000-4000-8000-00000000000${index}`,
      title: index === 3 ? "Snell's law" : `Mechanics lecture ${index}`,
      course_id: index === 3 ? optics : courseId,
      course_title: index === 3 ? "Optics" : "Mechanics",
    }));
    api((url) => {
      if (url.pathname === "/api/v1/lectures") return json(many);
      if (url.pathname === "/api/v1/courses") return json([...courses, { id: optics, title: "Optics", created_at: "2026-11-02T12:00:00Z" }]);
      return undefined;
    });
    render(ui());
    const search = await screen.findByRole("searchbox", { name: label("lectures.search") });
    fireEvent.change(search, { target: { value: "snell" } });
    expect(screen.getByText("Snell's law")).toBeInTheDocument();
    expect(screen.queryByText("Mechanics lecture 0")).not.toBeInTheDocument();
    fireEvent.change(search, { target: { value: "" } });
    fireEvent.change(screen.getByRole("combobox", { name: label("lectures.filterCourse") }), { target: { value: optics } });
    expect(screen.getByText("Snell's law")).toBeInTheDocument();
    expect(screen.queryByText("Mechanics lecture 1")).not.toBeInTheDocument();
    fireEvent.change(search, { target: { value: "nothing like this" } });
    expect(screen.getByText(label("lectures.noMatch"))).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: label("lectures.clearFilters") }));
    expect(screen.getByText("Mechanics lecture 0")).toBeInTheDocument();
  });

  it("keeps AI permissions off the lecture rows: they are a course setting, on the course's page", async () => {
    signInProfessor();
    api();
    render(ui());
    await screen.findByText("Bernoulli's principle");
    expect(screen.queryByRole("link", { name: new RegExp(label("teaching.autonomy")) })).not.toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: /^Mechanics/ })[0]).toHaveAttribute("href", `/courses/${courseId}`);
  });

  it("does not read silence as understanding", async () => {
    signInProfessor();
    api((url) => url.pathname === "/api/v1/lectures" ? json([{ ...lectures[0], accepted_signals: 0, unique_participants: 0 }]) : undefined);
    render(ui());
    expect(await screen.findByText(label("lectures.quiet"))).toBeInTheDocument();
  });

  it("opens the session guide until a lecture has run to the end, then keeps it as one row", async () => {
    signInProfessor();
    api((url) => url.pathname === "/api/v1/lectures" ? json([{ ...lectures[0], status: "scheduled" }]) : undefined);
    const { unmount } = render(ui());
    const guide = (await screen.findByText(label("guide.title"))).closest("details");
    expect(guide).toHaveAttribute("open");
    unmount();
    api();
    render(ui());
    // A lecturer who has finished a lecture keeps the help one click away, closed.
    expect((await screen.findByText(label("guide.title"))).closest("details")).not.toHaveAttribute("open");
  });

  it("offers the first steps and course creation when there are no courses", async () => {
    signInProfessor();
    api((url) => url.pathname === "/api/v1/courses" ? json([]) : url.pathname === "/api/v1/lectures" ? json([]) : undefined);
    render(ui());
    expect(await screen.findByRole("heading", { name: label("lectures.emptyTitle") })).toBeInTheDocument();
    expect(screen.getByLabelText(label("lectures.courseName"))).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: label("prof.home.new") })).not.toBeInTheDocument();
  });

  it("offers one New lecture button when a course has no lectures yet, as a course page does", async () => {
    signInProfessor();
    api((url) => url.pathname === "/api/v1/lectures" ? json([]) : undefined);
    render(ui());
    await screen.findByRole("heading", { level: 2, name: label("lectures.courses") });
    expect(screen.getAllByRole("button", { name: label("prof.home.new") })).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: label("prof.home.new") }));
    expect(screen.getByLabelText(label("prof.home.lectureTitle"))).toBeInTheDocument();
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

  it("says why an empty course name is not accepted instead of doing nothing", async () => {
    signInProfessor();
    const transport = api();
    render(ui());
    await screen.findByRole("heading", { level: 2, name: label("lectures.courses") });
    fireEvent.click(screen.getByRole("button", { name: label("lectures.createCourse") }));
    expect(await screen.findByText(label("form.minTwo"))).toBeInTheDocument();
    expect(transport.mock.calls.some(([, init]) => (init as RequestInit | undefined)?.method === "POST")).toBe(false);
  });

  describe("groups", () => {
    const is21 = { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1", label: "IS-21" };
    const is22 = { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2", label: "IS-22" };
    const groupList = [
      { ...is21, lecture_count: 2, created_at: "2026-11-01T12:00:00Z" },
      { ...is22, lecture_count: 1, created_at: "2026-11-01T12:00:00Z" },
    ];
    const grouped = [
      { ...lectures[0], lecture_id: "00000000-0000-4000-8000-000000000001", title: "Stream lecture", groups: [is21, is22] },
      { ...lectures[0], lecture_id: "00000000-0000-4000-8000-000000000002", title: "Only IS-21", groups: [is21] },
      { ...lectures[0], lecture_id: "00000000-0000-4000-8000-000000000003", title: "No group yet", groups: [] },
    ];

    function groupedApi(extra?: (url: URL, init: RequestInit) => Response | undefined) {
      return api((url, init) => {
        const custom = extra?.(url, init);
        if (custom) return custom;
        if (url.pathname === "/api/v1/lectures" && (init.method ?? "GET") === "GET") return json(grouped);
        if (url.pathname === "/api/v1/groups" && (init.method ?? "GET") === "GET") return json(groupList);
        return undefined;
      });
    }

    it("shows each lecture's groups and filters the list by group", async () => {
      signInProfessor();
      groupedApi();
      render(ui());
      expect(await screen.findByRole("columnheader", { name: label("groups.col") })).toBeInTheDocument();
      expect(screen.getByText(label("groups.none"))).toBeInTheDocument();
      const filter = screen.getByRole("group", { name: label("groups.filter") });
      expect(within(filter).getByRole("button", { name: label("groups.filter.all") })).toHaveAttribute("aria-pressed", "true");
      fireEvent.click(within(filter).getByRole("button", { name: "IS-22" }));
      expect(within(filter).getByRole("button", { name: "IS-22" })).toHaveAttribute("aria-pressed", "true");
      expect(screen.getByText("Stream lecture")).toBeInTheDocument();
      expect(screen.queryByText("Only IS-21")).not.toBeInTheDocument();
      expect(screen.queryByText("No group yet")).not.toBeInTheDocument();
    });

    it("lists the groups with their lecture counts and adds a new one", async () => {
      signInProfessor();
      const created = { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3", label: "IS-23", lecture_count: 0, created_at: "2026-11-01T12:00:00Z" };
      const transport = groupedApi((url, init) => url.pathname === "/api/v1/groups" && init.method === "POST" ? json(created, 201) : undefined);
      render(ui());
      const aside = await screen.findByRole("complementary", { name: label("groups.title") });
      expect(within(aside).getByText("IS-21")).toBeInTheDocument();
      fireEvent.change(within(aside).getByLabelText(label("groups.newLabel")), { target: { value: "  IS-23 " } });
      fireEvent.click(within(aside).getByRole("button", { name: label("groups.add") }));
      expect(await within(aside).findByText("IS-23")).toBeInTheDocument();
      const post = transport.mock.calls.find(([url, init]) => String(url).endsWith("/api/v1/groups") && (init as RequestInit).method === "POST");
      expect(JSON.parse(String((post?.[1] as RequestInit).body))).toEqual({ label: "IS-23" });
    });

    it("starts a new lecture with the course's last groups and a three-day review", async () => {
      signInProfessor();
      const transport = groupedApi((url, init) => url.pathname === "/api/v1/lectures" && init.method === "POST"
        ? json({ ...lectures[0], lecture_id: "33333333-3333-4333-8333-333333333333" }, 201) : undefined);
      render(ui());
      await screen.findByText("Stream lecture");
      fireEvent.click(screen.getByRole("button", { name: label("prof.home.new") }));
      const dialog = screen.getByRole("dialog");
      const picker = within(dialog).getByRole("group", { name: new RegExp(label("groups.many")) });
      expect(within(picker).getByRole("button", { name: "IS-21" })).toHaveAttribute("aria-pressed", "true");
      expect(within(picker).getByRole("button", { name: "IS-22" })).toHaveAttribute("aria-pressed", "true");
      expect(within(dialog).getByRole("radio", { name: label("review.window.three") })).toHaveAttribute("aria-checked", "true");
      fireEvent.click(within(picker).getByRole("button", { name: "IS-22" }));
      fireEvent.change(within(dialog).getByLabelText(label("prof.home.lectureTitle")), { target: { value: "Pascal's law" } });
      fireEvent.click(within(dialog).getByRole("button", { name: new RegExp(label("prof.home.create")) }));
      await waitFor(() => expect(navigation.push).toHaveBeenCalledWith("/p/33333333-3333-4333-8333-333333333333"));
      const post = transport.mock.calls.find(([url, init]) => String(url).endsWith("/api/v1/lectures") && (init as RequestInit).method === "POST");
      const body = JSON.parse(String((post?.[1] as RequestInit).body));
      expect(body.group_ids).toEqual([is21.id]);
      const closes = new Date(body.replay_closes_at);
      const expected = new Date();
      expected.setDate(expected.getDate() + 3);
      expect(closes.toDateString()).toBe(expected.toDateString());
      expect([closes.getHours(), closes.getMinutes()]).toEqual([23, 59]);
    });

    it("lowers a group's lecture count when its lecture is deleted", async () => {
      signInProfessor();
      groupedApi((_url, init) => init.method === "DELETE" ? new Response(null, { status: 204 }) : undefined);
      render(ui());
      const aside = await screen.findByRole("complementary", { name: label("groups.title") });
      const rowOf = (name: string) => within(aside).getByText(name).closest("li") as HTMLElement;
      expect(rowOf("IS-21")).toHaveTextContent("2 lectures");
      fireEvent.click(screen.getByRole("button", { name: "More actions for “Stream lecture”" }));
      fireEvent.click(screen.getByRole("menuitem", { name: label("lectures.delete") }));
      fireEvent.click(screen.getByRole("button", { name: label("lectures.delete.confirm") }));
      await waitFor(() => expect(rowOf("IS-21")).toHaveTextContent("1 lecture"));
      expect(rowOf("IS-22")).toHaveTextContent("0 lectures");
    });

    it("sets a custom closing day and time from the calendar", async () => {
      signInProfessor();
      groupedApi();
      render(ui());
      await screen.findByText("Stream lecture");
      fireEvent.click(screen.getByRole("button", { name: label("prof.home.new") }));
      const dialog = screen.getByRole("dialog");
      fireEvent.click(within(dialog).getByRole("radio", { name: label("review.window.custom") }));
      const target = new Date();
      target.setDate(target.getDate() + 10);
      if (target.getMonth() !== new Date().getMonth()) {
        fireEvent.click(within(dialog).getByRole("button", { name: label("review.window.nextMonth") }));
      }
      const dayName = new Intl.DateTimeFormat("en", { day: "numeric", month: "long" }).format(target);
      fireEvent.click(within(dialog).getByRole("button", { name: dayName }));
      fireEvent.click(within(dialog).getByRole("button", { name: "18:00" }));
      expect(within(dialog).getByLabelText(label("review.window.time"))).toHaveValue("18:00");
      expect(within(dialog).getByRole("button", { name: dayName })).toHaveAttribute("aria-pressed", "true");
      expect(within(dialog).getByText("10 days after the lecture")).toBeInTheDocument();
    });
  });
});

describe("deleting a finished lecture", () => {
  const liveLecture = { ...lectures[0], lecture_id: "33333333-3333-4333-8333-333333333333", title: "Running lecture", status: "live" } as Lecture;
  const more = "More actions for “Bernoulli's principle”";
  const deletes = (transport: ReturnType<typeof api>) =>
    transport.mock.calls.filter((call) => (call[1] as RequestInit | undefined)?.method === "DELETE");

  async function askToDelete() {
    fireEvent.click(await screen.findByRole("button", { name: more }));
    fireEvent.click(screen.getByRole("menuitem", { name: label("lectures.delete") }));
    return screen.getByRole("dialog", { name: label("lectures.delete.title") });
  }
  const confirm = () => fireEvent.click(screen.getByRole("button", { name: label("lectures.delete.confirm") }));

  it("offers delete only for ended lectures", async () => {
    signInProfessor();
    api((url) => url.pathname === "/api/v1/lectures" ? json([...lectures, liveLecture]) : undefined);
    render(ui());
    expect(await screen.findByRole("button", { name: more })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "More actions for “Running lecture”" })).not.toBeInTheDocument();
  });

  it("deletes after confirmation and drops the row", async () => {
    signInProfessor();
    const transport = api((_url, init) => init.method === "DELETE" ? new Response(null, { status: 204 }) : undefined);
    render(ui());
    await askToDelete();
    confirm();
    await waitFor(() => expect(screen.queryByText("Bernoulli's principle")).not.toBeInTheDocument());
    expect(deletes(transport)).toHaveLength(1);
    expect(String(deletes(transport)[0]?.[0])).toContain(`/api/v1/lectures/${lectureId}`);
    expect(screen.getByText(label("lectures.delete.done"))).toBeInTheDocument();
  });

  it("keeps the lecture when cancelled", async () => {
    signInProfessor();
    const transport = api();
    render(ui());
    await askToDelete();
    fireEvent.click(screen.getByRole("button", { name: label("lectures.delete.keep") }));
    expect(deletes(transport)).toHaveLength(0);
    expect(screen.getByText("Bernoulli's principle")).toBeInTheDocument();
  });

  it("treats 404 as already deleted", async () => {
    signInProfessor();
    api((_url, init) => init.method === "DELETE" ? apiFailure(404) : undefined);
    render(ui());
    await askToDelete();
    confirm();
    await waitFor(() => expect(screen.queryByText("Bernoulli's principle")).not.toBeInTheDocument());
    expect(screen.queryByText(label("lectures.delete.failed"))).not.toBeInTheDocument();
  });

  it("keeps the row and reports failure on a server error", async () => {
    signInProfessor();
    api((_url, init) => init.method === "DELETE" ? apiFailure(500) : undefined);
    render(ui());
    await askToDelete();
    confirm();
    expect(await screen.findByText(label("lectures.delete.failed"))).toBeInTheDocument();
    expect(screen.getAllByText("Bernoulli's principle").length).toBeGreaterThan(0);
  });
});
