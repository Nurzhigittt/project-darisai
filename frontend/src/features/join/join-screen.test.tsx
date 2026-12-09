import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { JoinScreen } from "@/features/join/join-screen";
import { API_URL, type JoinPreview, type JoinResponse } from "@/lib/api/client";
import { I18nProvider } from "@/lib/i18n";
import { getSession } from "@/lib/storage/db";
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
  it("previews a joinable lecture and shows the connection state", async () => {
    const transport = stubFetch(() => json(preview));
    renderJoin();
    expect(await screen.findByTestId("lecture-title")).toHaveTextContent("Thermodynamics");
    expect(screen.getByRole("button", { name: "Join lecture" })).toBeEnabled();
    expect(screen.getByText("Connected")).toBeInTheDocument();
    expect(transport).toHaveBeenCalledTimes(1);
    expect(String(transport.mock.calls[0]?.[0])).toBe(`${API_URL}/api/v1/join/ABC234/preview`);
  });

  it("does not call the API for a malformed code", async () => {
    const transport = stubFetch(() => json(preview));
    renderJoin("ABC");
    expect(await screen.findByText("That code does not match a lecture")).toBeInTheDocument();
    expect(transport).not.toHaveBeenCalled();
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
    expect(screen.getByText("Connected")).toBeInTheDocument();
    expect(screen.queryByText("Check your connection. The code has not been used.")).not.toBeInTheDocument();
  });

  it.each([
    [404, "That code does not match a lecture"],
    [409, "This lecture has ended"],
    [500, "We cannot reach the lecture right now"],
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
});
