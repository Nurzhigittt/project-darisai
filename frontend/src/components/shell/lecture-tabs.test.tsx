import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { LectureTabs } from "@/components/shell/lecture-tabs";
import { I18nProvider } from "@/lib/i18n";
import { dictionaries } from "@/lib/i18n/dictionaries";

const label = (key: string) => dictionaries.en[key] ?? key;
const id = "11111111-1111-4111-8111-111111111111";

beforeEach(() => { window.localStorage.clear(); window.localStorage.setItem("daris.locale", "en"); });

describe("LectureTabs", () => {
  it("closes the live tab once the lecture has ended and says why", () => {
    render(<I18nProvider><LectureTabs lectureId={id} current="results" status="ended" /></I18nProvider>);
    expect(screen.queryByRole("link", { name: label("shell.tabs.live") })).not.toBeInTheDocument();
    const closed = screen.getByTitle(label("shell.tabs.liveEnded"));
    expect(closed).toHaveAttribute("aria-disabled", "true");
    expect(closed).toHaveTextContent(label("shell.tabs.live"));
    expect(screen.getByRole("link", { name: label("shell.tabs.recs") })).toHaveAttribute("href", `/brief/${id}`);
    expect(screen.queryByTitle(label("shell.tabs.afterEnd"))).not.toBeInTheDocument();
  });

  it("says results open at the start and recommendations at the end, before a lecture starts", () => {
    render(<I18nProvider><LectureTabs lectureId={id} current="live" status="scheduled" /></I18nProvider>);
    expect(screen.getByTitle(label("shell.tabs.afterStart"))).toHaveTextContent(label("shell.tabs.results"));
    expect(screen.getByTitle(label("shell.tabs.afterEnd"))).toHaveTextContent(label("shell.tabs.recs"));
  });

  it("keeps every tab on one line: a locked tab is its name and a lock, with the reason in its tooltip", () => {
    render(<I18nProvider><LectureTabs lectureId={id} current="live" status="scheduled" /></I18nProvider>);
    for (const [key, name] of [["afterStart", "results"], ["afterEnd", "recs"]]) {
      const tab = screen.getByTitle(label(`shell.tabs.${key}`));
      expect(tab).toHaveAttribute("aria-disabled", "true");
      expect(tab.querySelector("svg")).not.toBeNull();
      // Only the name shows; the reason is read out, not printed beside or under it.
      const visible = Array.from(tab.childNodes).filter((node) => !(node instanceof HTMLElement && node.classList.contains("sr-only")));
      expect(visible.map((node) => node.textContent).join("")).toBe(label(`shell.tabs.${name}`));
      expect(tab).toHaveTextContent(label(`shell.tabs.${key}`));
    }
    expect(screen.getByRole("navigation")).not.toHaveTextContent("·");
  });

  it("keeps the live tab open while the lecture runs", () => {
    render(<I18nProvider><LectureTabs lectureId={id} current="results" status="live" /></I18nProvider>);
    expect(screen.getByRole("link", { name: label("shell.tabs.live") })).toHaveAttribute("href", `/p/${id}`);
    const recs = screen.getByTitle(label("shell.tabs.afterEnd"));
    expect(recs).toHaveAttribute("aria-disabled", "true");
    // The reason belongs to the disabled tab: no loose note trails the tab row.
    expect(recs.parentElement?.lastElementChild).toBe(recs);
  });
});
