import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { I18nProvider } from "@/lib/i18n";
import { dictionaries } from "@/lib/i18n/dictionaries";
import { ThemeProvider } from "@/lib/theme";
import { signInProfessor } from "@/test/api-mocks";

const label = (key: string) => dictionaries.en[key] ?? key;
const wrap = (node: React.ReactNode) => render(<ThemeProvider><I18nProvider>{node}</I18nProvider></ThemeProvider>);

describe("main navigation", () => {
  beforeEach(() => { localStorage.clear(); localStorage.setItem("daris.locale", "en"); });

  it("has one 'My materials' entry and no technical /status link", async () => {
    wrap(<SiteHeader />);
    fireEvent.click(await screen.findByRole("button", { name: label("nav.menu") }));
    const nav = screen.getAllByRole("navigation", { name: label("nav.main") });
    for (const item of nav) {
      const links = within(item).getAllByRole("link").map((a) => a.getAttribute("href"));
      expect(links.filter((href) => href === "/materials")).toHaveLength(1);
      expect(links).not.toContain("/status");
      expect(links).not.toContain("/gapcards");
    }
    expect(screen.getAllByRole("link", { name: label("materials.title") }).length).toBeGreaterThan(0);
  });

  it("offers a signed-in lecturer their lectures instead of the login", async () => {
    signInProfessor();
    wrap(<SiteHeader current="privacy" />);
    expect(await screen.findByRole("link", { name: label("shell.nav.myLectures") })).toHaveAttribute("href", "/professor");
    expect(screen.queryByRole("link", { name: label("shell.nav.teacherLogin") })).not.toBeInTheDocument();
  });

  it("does not link the status page from the footer", async () => {
    wrap(<SiteFooter />);
    const nav = await screen.findByRole("navigation", { name: label("footer.product") });
    const links = within(nav).getAllByRole("link").map((a) => a.getAttribute("href"));
    expect(links).toContain("/materials");
    expect(links).not.toContain("/status");
  });

  it("does not expose raw API endpoints as footer links", async () => {
    wrap(<SiteFooter />);
    const nav = await screen.findByRole("navigation", { name: label("footer.product") });
    const links = within(nav).getAllByRole("link").map((a) => a.getAttribute("href") ?? "");
    expect(links.filter((href) => href.includes("/api/v1/"))).toEqual([]);
    expect(links).toContain("/privacy");
  });
});
