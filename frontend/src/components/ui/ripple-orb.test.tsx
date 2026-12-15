import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { RippleOrb } from "@/components/ui/ripple-orb";
import { I18nProvider } from "@/lib/i18n";

function renderOrb(
  props: Partial<React.ComponentProps<typeof RippleOrb>> = {},
) {
  return render(
    <I18nProvider>
      <RippleOrb
        state="connected"
        availability="ok"
        intensity={0}
        statusLabel="few_signals"
        {...props}
      />
    </I18nProvider>,
  );
}

function orb(props: Partial<React.ComponentProps<typeof RippleOrb>> = {}) {
  return (
    <I18nProvider>
      <RippleOrb state="connected" availability="ok" intensity={0} statusLabel="few_signals" announce {...props} />
    </I18nProvider>
  );
}

describe("RippleOrb", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("announces a room state only once it has held for a few seconds", () => {
    vi.useFakeTimers();
    const { rerender } = render(orb());
    const region = screen.getByTestId("ripple-announcement");
    expect(region).toHaveAttribute("aria-live", "polite");
    expect(region).toHaveTextContent("State of the room: Few signals");

    // A flicker to "rising" and back says nothing.
    rerender(orb({ state: "rising", intensity: 0.4, statusLabel: "rising" }));
    act(() => vi.advanceTimersByTime(1500));
    rerender(orb());
    act(() => vi.advanceTimersByTime(4000));
    expect(region).toHaveTextContent("State of the room: Few signals");

    rerender(orb({ state: "cluster", intensity: 0.8, statusLabel: "clarification_may_be_helpful" }));
    act(() => vi.advanceTimersByTime(2900));
    expect(region).toHaveTextContent("State of the room: Few signals");
    act(() => vi.advanceTimersByTime(200));
    expect(region).toHaveTextContent("State of the room: An explanation may help");
  });

  it("does not add a live region unless asked", () => {
    renderOrb();
    expect(screen.queryByTestId("ripple-announcement")).not.toBeInTheDocument();
  });

  it("labels silence as few signals, never universal understanding", () => {
    renderOrb();
    expect(screen.getByText("Few signals")).toBeInTheDocument();
    expect(screen.queryByText(/everyone understands/i)).not.toBeInTheDocument();
  });

  it("renders a sustained cluster as a clarification prompt", () => {
    renderOrb({
      state: "cluster",
      intensity: 0.8,
      statusLabel: "clarification_may_be_helpful",
    });
    expect(screen.getByText("An explanation may help")).toBeInTheDocument();
  });

  it("renders insufficient participation as insufficient data", () => {
    renderOrb({
      availability: "insufficient_participation",
      statusLabel: "insufficient_participation",
    });
    expect(screen.getByText("Not enough people to judge yet")).toBeInTheDocument();
  });

  it("gives too few participants no state colour and no ripple rings", () => {
    const { container } = renderOrb({
      state: "rising",
      intensity: 0.9,
      availability: "insufficient_participation",
      statusLabel: "insufficient_participation",
    });
    const orb = screen.getByRole("img");
    expect(orb).toHaveAttribute("data-orb-state", "insufficient");
    expect(orb.style.getPropertyValue("--ripple-color")).toBe("var(--control-border)");
    expect(container.querySelector(".motion-safe\\:animate-ripple")).toBeNull();
  });

  it("rests while the lecture is paused", () => {
    renderOrb({ state: "cluster", intensity: 0.8, statusLabel: "clarification_may_be_helpful", paused: true });
    expect(screen.getByRole("img")).toHaveAttribute("data-orb-state", "paused");
    expect(screen.getByText("Lecture paused")).toBeInTheDocument();
    expect(screen.queryByText("An explanation may help")).not.toBeInTheDocument();
  });

  it("uses an unavailable state when the connection is down", () => {
    renderOrb({ availability: "connection_unavailable" });
    expect(screen.getByText("Connection unavailable")).toBeInTheDocument();
  });
});
