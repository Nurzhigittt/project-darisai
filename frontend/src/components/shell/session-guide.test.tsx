import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { SessionGuide } from "@/components/shell/session-guide";
import { I18nProvider } from "@/lib/i18n";
import { dictionaries } from "@/lib/i18n/dictionaries";

const label = (key: string) => dictionaries.en[key] ?? key;
const professorId = "test-professor";
const view = (defaultOpen: boolean) => <I18nProvider><SessionGuide professorId={professorId} defaultOpen={defaultOpen} /></I18nProvider>;

function details() {
  return screen.getByText(label("guide.title")).closest("details")!;
}

/** jsdom does not toggle <details> on a summary click; do what the browser does. */
function toggle(element: HTMLDetailsElement) {
  element.open = !element.open;
  fireEvent(element, new Event("toggle"));
}

beforeEach(() => { window.localStorage.clear(); window.localStorage.setItem("daris.locale", "en"); });

describe("SessionGuide", () => {
  it("walks through a session in four ordered steps, from the code to the seminar task", () => {
    render(view(true));
    expect(details()).toHaveAttribute("open");
    const steps = screen.getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent);
    expect(steps).toEqual([1, 2, 3, 4].map((step) => label(`guide.step${step}.title`)));
    // Silence is never sold as understanding.
    expect(screen.getByText(/Few signals does not mean everything is clear/)).toBeInTheDocument();
  });

  it("stays one row for a lecturer who closed it, and opens again on request", () => {
    const { unmount } = render(view(true));
    toggle(details());
    expect(window.localStorage.getItem(`daris.guide.session.v1:${professorId}`)).toBe("closed");
    unmount();
    render(view(true));
    expect(details()).not.toHaveAttribute("open");
    toggle(details());
    expect(window.localStorage.getItem(`daris.guide.session.v1:${professorId}`)).toBe("open");
  });

  it("does not record a choice the lecturer never made", () => {
    render(view(true));
    fireEvent(details(), new Event("toggle"));
    expect(window.localStorage.getItem(`daris.guide.session.v1:${professorId}`)).toBeNull();
  });
});
