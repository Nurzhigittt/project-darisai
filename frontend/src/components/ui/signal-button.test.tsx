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

  it("shows a disabled cooldown with remaining seconds", () => {
    const onClick = vi.fn();
    renderButton({ state: "cooldown", cooldownRemainingMs: 8_000, cooldownTotalMs: 15_000, onClick });
    const button = screen.getByTestId("signal-button");
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).toHaveAccessibleName("Ready again in 8 s");
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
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
