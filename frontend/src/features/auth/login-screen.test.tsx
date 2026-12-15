import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LoginScreen } from "@/features/auth/login-screen";
import { I18nProvider } from "@/lib/i18n";
import { dictionaries } from "@/lib/i18n/dictionaries";
import { ThemeProvider } from "@/lib/theme";
import { stubFetch, json } from "@/test/api-mocks";

const navigation = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => navigation }));

const label = (key: string) => dictionaries.en[key] ?? key;
const ui = () => <I18nProvider><ThemeProvider><LoginScreen /></ThemeProvider></I18nProvider>;

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem("daris.locale", "en");
});
afterEach(() => { vi.unstubAllGlobals(); window.localStorage.clear(); });

describe("LoginScreen", () => {
  it("asks for the invite code on an empty submit instead of doing nothing", async () => {
    const transport = stubFetch(() => json({}));
    render(ui());
    fireEvent.click(await screen.findByRole("button", { name: label("prof.login.cta") }));
    expect(await screen.findByText(label("prof.login.required"))).toBeInTheDocument();
    expect(transport).not.toHaveBeenCalled();
  });

  it("does not offer SMS one-time-code autofill for the invite code", async () => {
    render(ui());
    expect(await screen.findByLabelText(label("prof.login.invite"))).toHaveAttribute("autocomplete", "off");
  });
});
