import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StatusScreen } from "@/features/status/status-screen";
import type { Status } from "@/lib/api/client";
import { I18nProvider } from "@/lib/i18n";
import { dictionaries } from "@/lib/i18n/dictionaries";
import { ThemeProvider } from "@/lib/theme";
import { apiFailure, json, stubFetch } from "@/test/api-mocks";

const label = (key: string) => dictionaries.en[key] ?? key;
const status: Status = {
  status: "ok", environment: "test", version: "0.0.0", timestamp: "2026-11-25T12:00:00Z", components: [],
  websocket_connections: 3, accepted_signals_total: 11, rejected_signals_total: 2, limits: {},
};

const ui = () => <I18nProvider><ThemeProvider><StatusScreen /></ThemeProvider></I18nProvider>;

beforeEach(() => { window.localStorage.clear(); window.localStorage.setItem("daris.locale", "en"); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); window.localStorage.clear(); });

describe("StatusScreen", () => {
  it("shows the factual status returned by the endpoint", async () => {
    const transport = stubFetch(() => json(status));
    render(ui());
    expect(await screen.findByText(label("status.connections"))).toBeInTheDocument();
    expect(screen.getByText("11")).toBeInTheDocument();
    expect(new URL(String(transport.mock.calls[0]?.[0])).pathname).toBe("/api/v1/status");
  });

  it("reports an unavailable endpoint instead of a fake healthy state", async () => {
    stubFetch(() => apiFailure(503));
    render(ui());
    expect(await screen.findByText(label("status.unavailable"))).toBeInTheDocument();
    expect(screen.queryByText(label("status.connections"))).not.toBeInTheDocument();
  });

  it("refreshes on demand and polls every 15 seconds", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const transport = stubFetch(() => json(status));
    render(ui());
    await waitFor(() => expect(transport).toHaveBeenCalledTimes(1));
    fireEvent.click(await screen.findByRole("button", { name: label("status.refresh") }));
    await waitFor(() => expect(transport).toHaveBeenCalledTimes(2));
    await act(async () => { vi.advanceTimersByTime(15_000); });
    await waitFor(() => expect(transport).toHaveBeenCalledTimes(3));
  });
});
