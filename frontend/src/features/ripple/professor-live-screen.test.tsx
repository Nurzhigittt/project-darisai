import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ProfessorLiveScreen } from "@/features/ripple/professor-live-screen";
import { ToastProvider } from "@/components/ui/toast";
import type { Lecture } from "@/lib/api/client";
import { getProfessorSession, saveProfessorSession } from "@/lib/auth/professor";
import { I18nProvider } from "@/lib/i18n";
import { dictionaries } from "@/lib/i18n/dictionaries";
import { ThemeProvider } from "@/lib/theme";
import { apiFailure, authorizationOf, json, professorToken, signInProfessor, stubFetch } from "@/test/api-mocks";

const navigation = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => navigation, usePathname: () => "/lectures/lecture/live" }));

// The real-time client is not under test here; record how the screen drives it.
const sockets = vi.hoisted(() => ({ created: [] as Array<{ token: string; connect: () => void; dispose: () => void }> }));
vi.mock("@/lib/ws/client", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/ws/client")>();
  class FakeSocket {
    connect = vi.fn();
    dispose = vi.fn();
    constructor(options: { token: string }) { sockets.created.push({ token: options.token, connect: this.connect, dispose: this.dispose }); }
  }
  return { ...original, DarisSocket: FakeSocket };
});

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

const ui = () => (
  <I18nProvider><ThemeProvider><ToastProvider><ProfessorLiveScreen lectureId={lectureId} /></ToastProvider></ThemeProvider></I18nProvider>
);

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem("daris.locale", "en");
  navigation.replace.mockReset();
  navigation.push.mockReset();
  sockets.created.length = 0;
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); window.localStorage.clear(); });

describe("ProfessorLiveScreen session handling", () => {
  it("redirects to login without requesting anything when there is no session", async () => {
    const transport = stubFetch(() => json(lecture()));
    render(ui());
    await waitFor(() => expect(navigation.replace).toHaveBeenCalledWith("/login"));
    expect(transport).not.toHaveBeenCalled();
    expect(sockets.created).toHaveLength(0);
  });

  it("loads the lecture with the professor token and opens the live connection", async () => {
    signInProfessor();
    const transport = stubFetch(() => json(lecture()));
    render(ui());
    expect(await screen.findByRole("heading", { name: "Bernoulli's principle" })).toBeInTheDocument();
    // The tab names the lecture and its state, not a generic "Live lecture".
    // The title is set by an effect after the heading renders, so wait for it.
    await waitFor(() => expect(document.title).toBe("Bernoulli's principle (live) · DärisAI"));
    expect(authorizationOf(transport.mock.calls[0])).toBe(`Bearer ${professorToken}`);
    await waitFor(() => expect(sockets.created).toHaveLength(1));
    expect(sockets.created[0]?.token).toBe(professorToken);
    expect(sockets.created[0]?.connect).toHaveBeenCalledTimes(1);
    expect(navigation.replace).not.toHaveBeenCalled();
  });

  it("ends the session and redirects to login on a server 401 while loading", async () => {
    signInProfessor();
    stubFetch(() => apiFailure(401));
    render(ui());
    await waitFor(() => expect(navigation.replace).toHaveBeenCalledWith("/login"));
    expect(getProfessorSession()).toBeNull();
    expect(sockets.created).toHaveLength(0);
  });

  it("shows an error state and keeps the session after a server failure", async () => {
    signInProfessor();
    stubFetch(() => apiFailure(500));
    render(ui());
    expect(await screen.findByText(label("errors.generic"))).toBeInTheDocument();
    expect(getProfessorSession()).not.toBeNull();
    expect(navigation.replace).not.toHaveBeenCalled();
  });

  it("names a missing lecture and leads back to the list instead of offering a retry", async () => {
    signInProfessor();
    stubFetch(() => apiFailure(404, "NOT_FOUND"));
    render(ui());
    expect(await screen.findByRole("heading", { level: 1, name: label("prof.live.notFoundTitle") })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: label("prof.live.backToLectures") })).toHaveAttribute("href", "/lectures");
    expect(screen.queryByRole("button", { name: label("common.retry") })).not.toBeInTheDocument();
  });

  it("shows how a session works before the lecture starts, and only then", async () => {
    signInProfessor();
    stubFetch((url) => url.pathname === "/api/v1/groups" ? json([]) : json(lecture({ status: "scheduled" })));
    const { unmount } = render(ui());
    expect((await screen.findByText(label("guide.title"))).closest("details")).toHaveAttribute("open");
    unmount();
    stubFetch(() => json(lecture()));
    render(ui());
    await screen.findByRole("heading", { name: "Bernoulli's principle" });
    expect(screen.queryByText(label("guide.title"))).not.toBeInTheDocument();
  });

  it("redirects to the summary when the lecture has already ended", async () => {
    signInProfessor();
    stubFetch(() => json(lecture({ status: "ended" })));
    render(ui());
    await waitFor(() => expect(navigation.replace).toHaveBeenCalledWith(`/lectures/${lectureId}/results`));
    expect(sockets.created).toHaveLength(0);
  });

  it("ends the session and redirects to login when a control action gets a 401", async () => {
    signInProfessor();
    stubFetch((url) => (url.pathname.endsWith("/control") ? apiFailure(401) : json(lecture())));
    render(ui());
    fireEvent.click(await screen.findByRole("button", { name: label("prof.live.pause") }));
    await waitFor(() => expect(navigation.replace).toHaveBeenCalledWith("/login"));
    expect(getProfessorSession()).toBeNull();
    // The control stays usable for another attempt after the redirect is issued.
    await waitFor(() => expect(screen.getByRole("button", { name: label("prof.live.pause") })).toBeEnabled());
  });

  it("keeps the session when a control action fails for another reason", async () => {
    signInProfessor();
    stubFetch((url) => (url.pathname.endsWith("/control") ? apiFailure(500) : json(lecture())));
    render(ui());
    fireEvent.click(await screen.findByRole("button", { name: label("prof.live.pause") }));
    await waitFor(() => expect(screen.getByRole("button", { name: label("prof.live.pause") })).toBeEnabled());
    expect(getProfessorSession()).not.toBeNull();
    expect(navigation.replace).not.toHaveBeenCalled();
  });

  it("never shows the server's own error text in a toast", async () => {
    signInProfessor();
    stubFetch((url) => (url.pathname.endsWith("/control") ? apiFailure(500) : json(lecture())));
    render(ui());
    fireEvent.click(await screen.findByRole("button", { name: label("prof.live.pause") }));
    expect(await screen.findByText(label("errors.generic"))).toBeInTheDocument();
    expect(screen.queryByText("Internal error detail should not be displayed.")).not.toBeInTheDocument();
  });

  it("reloads and says so when another tab already changed the lecture", async () => {
    signInProfessor();
    const transport = stubFetch((url) => (url.pathname.endsWith("/control") ? apiFailure(409, "INVALID_TRANSITION") : json(lecture())));
    render(ui());
    fireEvent.click(await screen.findByRole("button", { name: label("prof.live.pause") }));
    expect(await screen.findByText(label("prof.live.error.transition"))).toBeInTheDocument();
    await waitFor(() => expect(transport.mock.calls.filter(([url]) => !String(url).endsWith("/control"))).toHaveLength(2));
  });

  it("does not open the live connection with a session that expired while loading", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-26T12:00:00Z"));
    saveProfessorSession({
      accessToken: professorToken, professorId: "professor-test", name: "Test Professor",
      expiresAt: Math.floor(Date.now() / 1000) + 5,
    });
    stubFetch(() => {
      vi.setSystemTime(Date.now() + 10_000);
      return json(lecture());
    });
    await act(async () => { render(ui()); });
    await waitFor(() => expect(navigation.replace).toHaveBeenCalledWith("/login"));
    expect(getProfessorSession()).toBeNull();
    expect(sockets.created).toHaveLength(0);
  });
});

describe("ProfessorLiveScreen without keyboard shortcuts", () => {
  it("ignores P, S and E and shows no key hints", async () => {
    signInProfessor();
    const transport = stubFetch(() => json(lecture()));
    const { container } = render(ui());
    await screen.findByRole("button", { name: label("prof.live.pause") });
    for (const code of ["KeyP", "KeyS", "KeyE"]) fireEvent.keyDown(window, { key: code.slice(3).toLowerCase(), code });
    expect(transport.mock.calls.some(([url]) => String(url).endsWith("/control"))).toBe(false);
    expect(navigation.push).not.toHaveBeenCalled();
    expect(document.querySelector("dialog[open]")).toBeNull();
    expect(container.querySelector("kbd, [aria-keyshortcuts]")).toBeNull();
  });

  it("asks before ending, starting on the safe choice", async () => {
    signInProfessor();
    const transport = stubFetch(() => json(lecture()));
    Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
      configurable: true, value: function (this: HTMLDialogElement) { this.setAttribute("open", ""); },
    });
    render(ui());
    fireEvent.click(await screen.findByTestId("end-lecture"));
    await waitFor(() => expect(document.querySelector("dialog[open]")).toHaveTextContent(label("prof.live.confirmEndTitle")));
    expect(transport.mock.calls.some(([url]) => String(url).endsWith("/control"))).toBe(false);
    expect(document.activeElement).toHaveTextContent(label("common.cancel"));
    expect(document.querySelector("dialog[open]")).toHaveTextContent(label("prof.live.confirmEndBody"));
  });
});

describe("ProfessorLiveScreen groups", () => {
  const is21 = { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1", label: "IS-21" };
  const is22 = { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2", label: "IS-22" };
  const all = [
    { ...is21, lecture_count: 3, created_at: "2026-11-01T12:00:00Z" },
    { ...is22, lecture_count: 1, created_at: "2026-11-01T12:00:00Z" },
  ];

  it("lets the lecturer change the groups before the start", async () => {
    signInProfessor();
    const transport = stubFetch((url, init) => {
      if (url.pathname === "/api/v1/groups") return json(all);
      if (url.pathname.endsWith("/groups") && init.method === "PUT") return json(lecture({ status: "scheduled", groups: [is21, is22] }));
      return json(lecture({ status: "scheduled", groups: [is21] }));
    });
    render(ui());
    const picker = await screen.findByRole("group", { name: label("groups.lecture.title") });
    expect(await within(picker).findByRole("button", { name: "IS-22" })).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(within(picker).getByRole("button", { name: "IS-22" }));
    await waitFor(() => expect(within(picker).getByRole("button", { name: "IS-22" })).toHaveAttribute("aria-pressed", "true"));
    const put = transport.mock.calls.find(([, init]) => (init as RequestInit).method === "PUT");
    expect(String(put?.[0])).toContain(`/api/v1/lectures/${lectureId}/groups`);
    expect(JSON.parse(String((put?.[1] as RequestInit).body))).toEqual({ group_ids: [is21.id, is22.id] });
    expect(await screen.findByText(/One lecture and one code for IS-21 and IS-22/)).toBeInTheDocument();
  });

  it("puts the groups back when the server refuses the change", async () => {
    signInProfessor();
    stubFetch((url, init) => {
      if (url.pathname === "/api/v1/groups") return json(all);
      if (url.pathname.endsWith("/groups") && init.method === "PUT") return apiFailure(500);
      return json(lecture({ status: "scheduled", groups: [is21] }));
    });
    render(ui());
    const picker = await screen.findByRole("group", { name: label("groups.lecture.title") });
    fireEvent.click(await within(picker).findByRole("button", { name: "IS-22" }));
    expect(await screen.findByText(label("groups.lecture.saveFailed"))).toBeInTheDocument();
    expect(within(picker).getByRole("button", { name: "IS-22" })).toHaveAttribute("aria-pressed", "false");
  });

  it("shows the code with a copy button and the projector link before the start", async () => {
    signInProfessor();
    stubFetch((url) => url.pathname === "/api/v1/groups" ? json([]) : json(lecture({ status: "scheduled" })));
    render(ui());
    expect(within(await screen.findByTestId("join-code")).getByText("ABC123")).toHaveClass("sr-only");
    expect(screen.getByRole("button", { name: label("common.copyCode") })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: label("common.copyLink") })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: label("live.showOnScreen") })).toHaveAttribute("href", `/lectures/${lectureId}/present`);
  });

  it("names the fixed groups once the lecture runs, without a picker", async () => {
    signInProfessor();
    stubFetch(() => json(lecture({ groups: [is21, is22] })));
    render(ui());
    await screen.findByRole("heading", { name: "Bernoulli's principle" });
    expect(screen.queryByRole("group", { name: label("groups.lecture.title") })).not.toBeInTheDocument();
    expect(screen.getByText(/Groups IS-21 and IS-22: fixed until the lecture ends/)).toBeInTheDocument();
  });
});
