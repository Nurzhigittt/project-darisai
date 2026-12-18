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
    expect(screen.getByTitle(label("shell.tabs.afterStart"))).toHaveTextContent(label("shell.tabs.afterStartShort"));
    expect(screen.getByTitle(label("shell.tabs.afterEnd"))).toHaveTextContent(label("shell.tabs.recs"));
  });

  it("puts the reason on its own line under the tab name, with no separator", () => {
    render(<I18nProvider><LectureTabs lectureId={id} current="live" status="scheduled" /></I18nProvider>);
    for (const [key, name] of [["afterStart", "results"], ["afterEnd", "recs"]]) {
      const tab = screen.getByTitle(label(`shell.tabs.${key}`));
      const [nameLine, reasonLine] = Array.from(tab.children);
      expect(nameLine).toHaveTextContent(label(`shell.tabs.${name}`));
      expect(reasonLine?.textContent).toBe(label(`shell.tabs.${key}Short`));
      expect(tab).toHaveClass("flex-col");
    }
    expect(screen.getByRole("navigation")).not.toHaveTextContent("·");
  });

  it("keeps the live tab open while the lecture runs", () => {
    render(<I18nProvider><LectureTabs lectureId={id} current="results" status="live" /></I18nProvider>);
    expect(screen.getByRole("link", { name: label("shell.tabs.live") })).toHaveAttribute("href", `/p/${id}`);
    const recs = screen.getByTitle(label("shell.tabs.afterEnd"));
    expect(recs).toHaveAttribute("aria-disabled", "true");
    expect(recs).toHaveTextContent(label("shell.tabs.afterEndShort"));
    // The reason belongs to the disabled tab: no loose note trails the tab row.
    expect(recs.parentElement?.lastElementChild).toBe(recs);
  });
});
