import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { SignalButton } from "@/components/ui/signal-button";
import { I18nProvider } from "@/lib/i18n";

function renderButton(
  props: Partial<React.ComponentProps<typeof SignalButton>> = {},
) {
  return render(
    <I18nProvider>
      <SignalButton state="ready" onClick={() => {}} {...props} />
    </I18nProvider>,
  );
}

describe("SignalButton", () => {
  it("is actionable in the ready state", () => {
    const onClick = vi.fn();
    renderButton({ onClick });
    const button = screen.getByTestId("signal-button");
    expect(button).toBeEnabled();
    expect(button).toHaveAttribute("data-state", "ready");
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledOnce();
  });

  it("does not claim acceptance before an acknowledgement", () => {
    renderButton({ state: "sending" });
    expect(screen.getByTestId("signal-button")).toHaveTextContent("Sending…");
    expect(screen.getByTestId("signal-button")).toHaveAttribute(
      "data-state",
      "sending",
    );
  });

  it("counts the cooldown in the line under the circle, not inside it", () => {
    const onClick = vi.fn();
    renderButton({ state: "cooldown", cooldownRemainingMs: 8_000, cooldownTotalMs: 15_000, onClick });
    const button = screen.getByTestId("signal-button");
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).toHaveAccessibleName("Ready again in 8 s");
    // The circle holds the check and the ring only; the seconds live in the caption.
    expect(screen.queryByTestId("signal-countdown")).toBeNull();
    expect(Array.from(button.childNodes).filter((node) => !(node instanceof Element && node.querySelector(".sr-only"))).map((node) => node.textContent).join("")).not.toMatch(/\d/);
    const caption = screen.getByTestId("signal-caption");
    expect(caption).toHaveTextContent("Ready again in 8 s");
    // One line, whatever the language: the caption never wraps, and its digits keep one width.
    expect(caption).toHaveClass("whitespace-nowrap", "tabular-nums");
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("keeps the wait as a quiet ring that drains by the time left", () => {
    const { rerender } = renderButton({ state: "cooldown", cooldownRemainingMs: 7_200, cooldownTotalMs: 15_000 });
    // 7.2 s of 15 s left: 48 % of the ring remains, so 52 of 100 path units are hidden.
    expect(screen.getByTestId("signal-cooldown-ring")).toHaveAttribute("stroke-dashoffset", "52");
    rerender(<I18nProvider><SignalButton state="cooldown" cooldownRemainingMs={1_000} cooldownTotalMs={15_000} onClick={() => {}} /></I18nProvider>);
    expect(screen.getByTestId("signal-cooldown-ring").getAttribute("stroke-dashoffset")).toBe(String(100 - (1_000 / 15_000) * 100));
  });

  it("stays in the green family while sending, so the colour does not jump", () => {
    renderButton({ state: "sending" });
    expect(screen.getByTestId("signal-button").className).toMatch(/bg-good-soft/);
    expect(screen.getByTestId("signal-button").className).not.toMatch(/bg-primary\b/);
  });

  it("keeps keyboard focus while it is sending and cooling down", () => {
    const { rerender } = renderButton({ state: "ready" });
    const button = screen.getByTestId("signal-button");
    button.focus();
    for (const state of ["sending", "accepted", "cooldown"] as const) {
      rerender(<I18nProvider><SignalButton state={state} cooldownRemainingMs={5_000} onClick={() => {}} /></I18nProvider>);
      expect(document.activeElement).toBe(button);
    }
  });

  it("shows paused and offline states with text, not colour alone", () => {
    const { rerender } = renderButton({ state: "paused" });
    expect(screen.getByTestId("signal-button")).toHaveTextContent("The lecture is paused");
    rerender(
      <I18nProvider>
        <SignalButton state="offline" onClick={() => {}} />
      </I18nProvider>,
    );
    expect(screen.getByTestId("signal-button")).toHaveTextContent("No connection");
    // A tap offline is queued and sent when the connection returns.
    expect(screen.getByTestId("signal-button")).toBeEnabled();
  });
});
