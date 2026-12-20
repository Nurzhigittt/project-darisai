import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { JoinScreen } from "@/features/join/join-screen";
import { API_URL, type JoinPreview, type JoinResponse } from "@/lib/api/client";
import { I18nProvider } from "@/lib/i18n";
import { getSession, saveSession } from "@/lib/storage/db";
import { ThemeProvider } from "@/lib/theme";
import { apiFailure, json, stubFetch } from "@/test/api-mocks";

const navigation = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => navigation }));

const lectureId = "6b1c0e0e-7a53-4c64-9f21-2f2d6f6f8a11";
const lecture = { id: lectureId, title: "Thermodynamics", status: "live", language: "en", course_title: "Physics" } as const;
const preview: JoinPreview = { lecture, joinable: true, message: "ok" };
const joined: JoinResponse = {
  signal_token: "signal-token", replay_token: "replay-token", token_type: "temporary", lecture,
  ws_url: "ws://localhost/ws", offset_ms: 0, signal_cooldown_ms: 1000,
  signal_token_expires_at: "2099-01-01T00:00:00Z", replay_token_expires_at: "2099-01-02T00:00:00Z",
};

function renderJoin(code = "ABC234") {
  return render(<I18nProvider><ThemeProvider><JoinScreen code={code} /></ThemeProvider></I18nProvider>);
}

function setConnection(online: boolean) {
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(online);
  act(() => { window.dispatchEvent(new Event(online ? "online" : "offline")); });
}

beforeEach(() => {
  window.localStorage.clear();
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
});
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

describe("Join screen", () => {
  it("previews a joinable lecture without announcing the normal, online state", async () => {
    const transport = stubFetch(() => json(preview));
    renderJoin();
    expect(await screen.findByTestId("lecture-title")).toHaveTextContent("Thermodynamics");
    expect(screen.getByRole("button", { name: "Join lecture" })).toBeEnabled();
    expect(screen.queryByText("Connected")).not.toBeInTheDocument();
    expect(screen.queryByText("No connection")).not.toBeInTheDocument();
    expect(transport).toHaveBeenCalledTimes(1);
    expect(String(transport.mock.calls[0]?.[0])).toBe(`${API_URL}/api/v1/join/ABC234/preview`);
  });

  it("does not call the API for a malformed code", async () => {
    const transport = stubFetch(() => json(preview));
    renderJoin("ABC");
    expect(await screen.findByText("That code does not match a lecture")).toBeInTheDocument();
    expect(transport).not.toHaveBeenCalled();
  });

  it("lets the student correct a wrong code in place", async () => {
    stubFetch(() => json(preview));
    renderJoin("ABC");
    const input = await screen.findByRole("textbox", { name: "Lecture code" });
    expect(input).toHaveFocus();
    fireEvent.change(input, { target: { value: "xyz-789" } });
    expect(input).toHaveValue("XYZ789");
    fireEvent.submit(input.closest("form") as HTMLFormElement);
    expect(navigation.push).toHaveBeenCalledWith("/join/XYZ789");
  });

  it("does not call the API while the browser is offline", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    const transport = stubFetch(() => json(preview));
    renderJoin();
    expect(await screen.findByText("We cannot reach the lecture right now")).toBeInTheDocument();
    expect(screen.getByText("No connection")).toBeInTheDocument();
    expect(screen.getAllByText("Check your connection. The code has not been used.")).toHaveLength(2);
    expect(transport).not.toHaveBeenCalled();
  });

  it("shows and hides the offline banner as the connection changes", async () => {
    stubFetch(() => json(preview));
    renderJoin();
    await screen.findByTestId("lecture-title");
    expect(screen.queryByText("Check your connection. The code has not been used.")).not.toBeInTheDocument();

    setConnection(false);
    expect(screen.getByText("No connection")).toBeInTheDocument();
    expect(screen.getByText("Check your connection. The code has not been used.")).toBeInTheDocument();

    setConnection(true);
    expect(screen.queryByText("No connection")).not.toBeInTheDocument();
    expect(screen.queryByText("Check your connection. The code has not been used.")).not.toBeInTheDocument();
  });

  it.each([
    [404, "That code does not match a lecture"],
    [409, "This lecture has ended"],
    // A server fault is not the student's connection: it is named as ours.
    [500, "DärisAI is not responding"],
    [429, "DärisAI is not responding"],
  ])("maps a %i preview response to the right state", async (status, title) => {
    stubFetch(() => apiFailure(status));
    renderJoin();
    expect(await screen.findByText(title)).toBeInTheDocument();
  });

  it("shows an ended lecture when the preview is not joinable", async () => {
    stubFetch(() => json({ ...preview, joinable: false }));
    renderJoin();
    expect(await screen.findByText("This lecture has ended")).toBeInTheDocument();
  });

  it("offers the saved review when this device joined the ended lecture", async () => {
    const endedId = "0a7f1c2e-1111-4c64-9f21-2f2d6f6f8a22";
    await saveSession({
      lectureId: endedId, joinCode: "RVW234", signalToken: "test-signal-pass", replayToken: "test-replay-pass",
      lecture: { id: endedId, title: "Entropy", course_title: "Physics", status: "ended", language: "en" },
      wsUrl: "ws://localhost/ws", joinedAt: "2026-12-15T09:00:00Z", signalTokenExpiresAt: "2026-12-15T10:00:00Z",
      replayTokenExpiresAt: "2099-01-01T00:00:00Z", nextSeq: 2, cooldownUntil: 0,
    });
    stubFetch(() => json({ ...preview, lecture: { ...lecture, id: endedId, status: "ended" }, joinable: false }));
    renderJoin("RVW234");
    expect(await screen.findByRole("link", { name: "Review my signals" })).toHaveAttribute("href", `/materials/${endedId}/review`);
    expect(screen.getByText(/saved on this device/)).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "Back" })).toHaveLength(1);
  });

  it("keeps a stranger's ended lecture to a way back", async () => {
    stubFetch(() => json({ ...preview, lecture: { ...lecture, id: "0a7f1c2e-2222-4c64-9f21-2f2d6f6f8a33" }, joinable: false }));
    renderJoin("XYZ234");
    expect(await screen.findByText("Ask your lecturer for a new join code.")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Review my signals" })).not.toBeInTheDocument();
  });

  it("joins, stores the temporary pass and opens the student screen", async () => {
    const transport = stubFetch((url) => (url.pathname.endsWith("/preview") ? json(preview) : json(joined)));
    renderJoin();
    fireEvent.click(await screen.findByRole("button", { name: "Join lecture" }));
    await waitFor(() => expect(navigation.replace).toHaveBeenCalledWith(`/s/${lectureId}`));
    const stored = await getSession(lectureId);
    expect(stored).toMatchObject({ lectureId, joinCode: "ABC234", signalToken: "signal-token", replayToken: "replay-token" });
    const post = transport.mock.calls.find(([, init]) => init?.method === "POST");
    expect(JSON.parse(String(post?.[1]?.body))).toEqual({ join_code: "ABC234" });
  });

  it("moves to the ended state when the lecture stopped before joining", async () => {
    stubFetch((url) => (url.pathname.endsWith("/preview") ? json(preview) : apiFailure(409, "LECTURE_NOT_LIVE")));
    renderJoin();
    fireEvent.click(await screen.findByRole("button", { name: "Join lecture" }));
    expect(await screen.findByText("This lecture has ended")).toBeInTheDocument();
    expect(navigation.replace).not.toHaveBeenCalled();
  });

  it("explains a network failure while joining and allows another attempt", async () => {
    stubFetch((url) => {
      if (url.pathname.endsWith("/preview")) return json(preview);
      throw new TypeError("Failed to fetch");
    });
    renderJoin();
    const button = await screen.findByRole("button", { name: "Join lecture" });
    fireEvent.click(button);
    await waitFor(() => expect(screen.getByRole("button", { name: "Join lecture" })).toBeEnabled());
    expect(navigation.replace).not.toHaveBeenCalled();
    expect(screen.getAllByText(/server could not be reached/i).length).toBeGreaterThan(0);
  });

  describe("with several groups on one lecture", () => {
    const groups = [
      { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1", label: "IS-21" },
      { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2", label: "IS-22" },
    ];
    const grouped: JoinPreview = { ...preview, lecture: { ...lecture, groups } };

    function groupedApi() {
      return stubFetch((url, init) => {
        if (url.pathname === "/api/v1/join" && init.method === "POST") return json({ ...joined, group: groups[1] });
        return json(grouped);
      });
    }

    it("asks for the group instead of a plain join button", async () => {
      groupedApi();
      renderJoin();
      expect(await screen.findByRole("heading", { name: "Your group" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /^IS-21/ })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /^IS-22/ })).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Join lecture" })).not.toBeInTheDocument();
    });

    it("confirms the tapped group and joins with it at once on Yes", async () => {
      const transport = groupedApi();
      renderJoin();
      fireEvent.click(await screen.findByRole("button", { name: /^IS-22/ }));
      expect(screen.getByRole("heading", { name: "Are you from IS-22?" })).toBeInTheDocument();
      expect(screen.getByRole("timer")).toHaveAccessibleName("5 s left");
      const yes = screen.getByRole("button", { name: "Yes, this is my group" });
      expect(yes).toHaveFocus();
      fireEvent.click(yes);
      await waitFor(() => expect(navigation.replace).toHaveBeenCalledWith(`/s/${lectureId}`));
      const call = transport.mock.calls.find(([url]) => String(url).endsWith("/api/v1/join"));
      expect(JSON.parse(String(call?.[1]?.body))).toEqual({ join_code: "ABC234", group_id: groups[1]?.id });
    });

    it("goes back to the list on cancel, with focus on the tapped group", async () => {
      const transport = groupedApi();
      renderJoin();
      fireEvent.click(await screen.findByRole("button", { name: /^IS-21/ }));
      fireEvent.click(screen.getByRole("button", { name: "Cancel, choose another" }));
      const card = await screen.findByRole("button", { name: /^IS-21/ });
      await waitFor(() => expect(card).toHaveFocus());
      expect(transport.mock.calls.some(([url]) => String(url).endsWith("/api/v1/join"))).toBe(false);
    });

    it("joins by itself when the countdown runs out", async () => {
      const transport = groupedApi();
      renderJoin();
      const card = await screen.findByRole("button", { name: /^IS-21/ });
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      try {
        fireEvent.click(card);
        for (let second = 4; second >= 1; second -= 1) {
          act(() => { vi.advanceTimersByTime(1_000); });
          expect(screen.getByRole("timer")).toHaveAccessibleName(`${second} s left`);
        }
        expect(transport.mock.calls.some(([url]) => String(url).endsWith("/api/v1/join"))).toBe(false);
        act(() => { vi.advanceTimersByTime(1_000); });
      } finally {
        vi.useRealTimers();
      }
      await waitFor(() => expect(navigation.replace).toHaveBeenCalledWith(`/s/${lectureId}`));
      const call = transport.mock.calls.find(([url]) => String(url).endsWith("/api/v1/join"));
      expect(JSON.parse(String(call?.[1]?.body))).toEqual({ join_code: "ABC234", group_id: groups[0]?.id });
    });

    it("shows the only group on the lecture without asking", async () => {
      stubFetch(() => json({ ...preview, lecture: { ...lecture, groups: [groups[0]] } }));
      renderJoin();
      expect(await screen.findByText("IS-21")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Join lecture" })).toBeEnabled();
    });
  });
});
