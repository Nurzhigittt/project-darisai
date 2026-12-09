import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PrivacyScreen } from "@/features/privacy/privacy-screen";
import type { PrivacyManifest } from "@/lib/api/client";
import { I18nProvider } from "@/lib/i18n";
import { ThemeProvider } from "@/lib/theme";
import { apiFailure, json, stubFetch } from "@/test/api-mocks";

const manifest: PrivacyManifest = {
  version: "test-1", generated_at: "2026-11-25T12:00:00Z", summary: "Aggregates only; no student accounts.",
  tables: [], not_collected: ["Names"], temporary_credentials: [], retention: ["Signals expire"],
  privacy_limitations: ["Pseudonymous, not anonymous"], allowlisted_personal_fields: [], verification: ["Manifest endpoint"],
};

const ui = () => <I18nProvider><ThemeProvider><PrivacyScreen /></ThemeProvider></I18nProvider>;

beforeEach(() => { window.localStorage.clear(); window.localStorage.setItem("daris.locale", "en"); });
afterEach(() => { vi.unstubAllGlobals(); window.localStorage.clear(); });

describe("PrivacyScreen", () => {
  it("renders the manifest returned by the real endpoint", async () => {
    const transport = stubFetch(() => json(manifest));
    render(ui());
    expect(await screen.findByText(manifest.summary)).toBeInTheDocument();
    expect(transport).toHaveBeenCalledTimes(1);
    expect(new URL(String(transport.mock.calls[0]?.[0])).pathname).toBe("/api/v1/privacy/manifest");
  });

  it("shows an error state instead of invented privacy claims when the manifest fails", async () => {
    stubFetch(() => apiFailure(500));
    render(ui());
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.queryByText(manifest.summary)).not.toBeInTheDocument();
  });
});
