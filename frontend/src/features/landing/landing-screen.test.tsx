import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { LandingScreen } from "@/features/landing/landing-screen";
import { landingCopy } from "@/features/landing/landing-copy";
import { DEMO_ACCEPTED_MS, DEMO_COOLDOWN_MS } from "@/features/landing/student-screen-preview";
import { I18nProvider } from "@/lib/i18n";
import { dictionaries } from "@/lib/i18n/dictionaries";
import { ThemeProvider } from "@/lib/theme";

const navigation = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => navigation }));

function renderLanding() {
  return render(<I18nProvider><ThemeProvider><LandingScreen /></ThemeProvider></I18nProvider>);
}

describe("landing interactions", () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem("daris.locale", "en");
    navigation.push.mockClear();
  });

  it("explains an incomplete code and returns focus to the code field", () => {
    renderLanding();
    const input = screen.getByLabelText(landingCopy.en.join.label);
    fireEvent.change(input, { target: { value: "ab" } });
    fireEvent.click(screen.getByRole("button", { name: landingCopy.en.join.button }));
    expect(screen.getByRole("alert")).toBeVisible();
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveFocus();
    expect(navigation.push).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole("group", { name: dictionaries.en["language.label"] })).getByRole("button", { name: "Қазақша" }));
    expect(screen.getByRole("alert")).toHaveTextContent(dictionaries.kk["join.invalid.body"]!);
    expect(input).toHaveAttribute("aria-invalid", "true");
  });

  it("backs the questions with the product's real numbers and opens the first answer", () => {
    renderLanding();
    const faq = document.getElementById("questions")!;
    const values = within(faq).getAllByRole("term").map((term) => term.textContent);
    expect(values).toEqual(landingCopy.en.faq.facts.map((fact) => fact.value));
    expect(values).toContain("15 s");
    expect(faq.querySelectorAll("details[open]")).toHaveLength(1);
    expect(faq.querySelector("details")).toHaveAttribute("open");
  });

  it("ends with one action: the closing band no longer repeats the lecturer login", () => {
    renderLanding();
    const closing = screen.getByRole("heading", { name: landingCopy.en.closing.title }).closest("section")!;
    expect(within(closing).getAllByRole("link")).toHaveLength(1);
    expect(within(closing).getByRole("link")).toHaveAttribute("href", "#join");
  });

  it("normalizes a complete code and uses the existing join route", () => {
    renderLanding();
    fireEvent.change(screen.getByLabelText(landingCopy.en.join.label), { target: { value: "abc123" } });
    fireEvent.click(screen.getByRole("button", { name: landingCopy.en.join.button }));
    expect(navigation.push).toHaveBeenCalledWith("/join/ABC123");
  });

  it("reads I, L and O as the digits codes use, keeps U, and submits the complete code", async () => {
    const user = userEvent.setup();
    renderLanding();
    const input = screen.getByLabelText(landingCopy.en.join.label);

    // Codes never contain I, L or O, so a student copying 1 or 0 from the board means a digit.
    await user.type(input, "l");
    expect(input).toHaveValue("1");
    await user.type(input, "iou1{Enter}");
    expect(input).toHaveValue("110U1");
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(navigation.push).not.toHaveBeenCalled();

    await user.type(input, "2{Enter}");
    expect(input).toHaveValue("110U12");
    expect(navigation.push).toHaveBeenCalledWith("/join/110U12");
  });

  it("runs the real student screen locally: a tap moves the example orb, then the button cools down and resets", () => {
    vi.useFakeTimers();
    try {
      const fetchSpy = vi.spyOn(globalThis, "fetch");
      const { container } = renderLanding();
      const orb = () => container.querySelector("figure [data-orb-state]");
      const status = () => container.querySelector("figure p[aria-live]");
      const button = () => within(container.querySelector("figure")!).getByTestId("signal-button");
      expect(orb()).toHaveAttribute("data-orb-state", "rising");
      expect(status()).toHaveTextContent(dictionaries.en["ripple.rising"]!);
      // The example is the student's real button, with the real label and the example caption.
      expect(button()).toHaveAccessibleName(dictionaries.en["student.signal"]!);
      expect(button()).toHaveAccessibleDescription(landingCopy.en.demo.caption);
      fireEvent.click(button());
      expect(button()).toHaveAttribute("data-state", "accepted");
      expect(orb()).toHaveAttribute("data-orb-state", "cluster");
      expect(status()).toHaveTextContent(landingCopy.en.demo.after);
      act(() => { vi.advanceTimersByTime(DEMO_ACCEPTED_MS + 300); });
      expect(button()).toHaveAttribute("data-state", "cooldown");
      act(() => { vi.advanceTimersByTime(DEMO_COOLDOWN_MS + 300); });
      expect(button()).toHaveAttribute("data-state", "ready");
      expect(orb()).toHaveAttribute("data-orb-state", "rising");
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it.each(["trigger", "navigation link"])("closes mobile navigation with Escape from the %s and returns focus", (focusTarget) => {
    renderLanding();
    const menu = screen.getByRole("button", { name: dictionaries.en["nav.menu"] });
    fireEvent.click(menu);
    const panel = document.getElementById("mobile-navigation");
    expect(panel).toBeInTheDocument();
    const target = focusTarget === "trigger"
      ? menu
      : within(panel!).getByRole("link", { name: dictionaries.en["materials.title"] });
    target.focus();
    expect(target).toHaveFocus();
    fireEvent.keyDown(target, { key: "Escape" });
    expect(document.getElementById("mobile-navigation")).not.toBeInTheDocument();
    expect(menu).toHaveFocus();
  });

  it("does not expose raw API endpoints or the status page as footer links", () => {
    renderLanding();
    const footer = screen.getByRole("contentinfo");
    const links = within(footer).getAllByRole("link").map((a) => a.getAttribute("href") ?? "");
    expect(links.filter((href) => href.includes("/api/v1/") || href.includes("/status"))).toEqual([]);
    expect(links).toContain("/privacy");
    expect(links).toContain("/materials");
  });

  it.each(["en", "ru", "kk"] as const)("shows the student's real button label in the example (%s)", async (locale) => {
    localStorage.setItem("daris.locale", locale);
    const { container } = renderLanding();
    const example = within(container.querySelector("figure")!).getByTestId("signal-button");
    await waitFor(() => expect(example).toHaveAccessibleName(dictionaries[locale]["student.signal"]!));
  });
});
