import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { LectureTabs } from "@/components/shell/lecture-tabs";
import { I18nProvider } from "@/lib/i18n";
import { dictionaries } from "@/lib/i18n/dictionaries";

const label = (key: string) => dictionaries.en[key] ?? key;
const id = "11111111-1111-4111-8111-111111111111";

beforeEach(() => { window.localStorage.clear(); window.localStorage.setItem("daris.locale", "en"); });

describe("LectureTabs", () => {
  it("closes the live tab once the lecture has ended and says why in the open", () => {
    render(<I18nProvider><LectureTabs lectureId={id} current="results" status="ended" /></I18nProvider>);
    expect(screen.queryByRole("link", { name: label("shell.tabs.live") })).not.toBeInTheDocument();
    const closed = screen.getByText(label("shell.tabs.live"));
    expect(closed).toHaveAttribute("aria-disabled", "true");
    expect(closed).toHaveAccessibleDescription(label("shell.tabs.note.ended"));
    expect(screen.getByRole("link", { name: label("shell.tabs.recs") })).toHaveAttribute("href", `/lectures/${id}/recommendations`);
    expect(screen.getByText(label("shell.tabs.note.ended"))).toBeVisible();
  });

  it("locks results and recommendations before a lecture starts, with one visible line for both", () => {
    render(<I18nProvider><LectureTabs lectureId={id} current="live" status="scheduled" /></I18nProvider>);
    for (const name of ["results", "recs"]) {
      const tab = screen.getByText(label(`shell.tabs.${name}`));
      expect(tab).toHaveAttribute("aria-disabled", "true");
      expect(tab.querySelector("svg")).not.toBeNull();
    }
    expect(screen.getByText(label("shell.tabs.note.scheduled"))).toBeVisible();
  });

  it("keeps the live tab open while the lecture runs", () => {
    render(<I18nProvider><LectureTabs lectureId={id} current="results" status="live" /></I18nProvider>);
    expect(screen.getByRole("link", { name: label("shell.tabs.live") })).toHaveAttribute("href", `/lectures/${id}/live`);
    const recs = screen.getByText(label("shell.tabs.recs"));
    expect(recs).toHaveAttribute("aria-disabled", "true");
    expect(recs).toHaveAccessibleDescription(label("shell.tabs.note.running"));
  });
});
