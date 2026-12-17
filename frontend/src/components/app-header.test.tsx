import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AppHeader } from "@/components/app-header";
import { LectureTabs } from "@/components/shell/lecture-tabs";
import { getProfessorSession } from "@/lib/auth/professor";
import { I18nProvider } from "@/lib/i18n";
import { dictionaries } from "@/lib/i18n/dictionaries";
import { ThemeProvider } from "@/lib/theme";
import { signInProfessor } from "@/test/api-mocks";

const navigation = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => navigation }));

const label = (key: string, locale: "en" | "ru" | "kk" = "en") => dictionaries[locale][key] ?? key;
const wrap = (node: React.ReactNode) => render(<I18nProvider><ThemeProvider>{node}</ThemeProvider></I18nProvider>);

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("daris.locale", "en");
  navigation.replace.mockReset();
});
afterEach(() => localStorage.clear());

describe("AppHeader", () => {
  it("marks the current professor section in the segmented navigation", async () => {
    signInProfessor();
    wrap(<AppHeader variant="professor" current="courses" />);
    const nav = await screen.findByRole("navigation", { name: label("nav.main") });
    expect(within(nav).getByRole("link", { name: label("shell.nav.courses") })).toHaveAttribute("aria-current", "page");
    expect(within(nav).getByRole("link", { name: label("shell.nav.lectures") })).not.toHaveAttribute("aria-current");
  });

  it("shows a neutral silhouette, not initials, and signs out from the account menu", async () => {
    signInProfessor();
    wrap(<AppHeader variant="professor" current="lectures" />);
    const account = screen.getByRole("button", { name: label("shell.account.menu") });
    expect(account.querySelector("svg circle")).not.toBeNull();
    expect(within(account).queryByText("TP")).not.toBeInTheDocument();
    expect(account).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(account);
    expect(account).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(screen.getByRole("menuitem", { name: label("shell.account.signOut") }));
    expect(getProfessorSession()).toBeNull();
    expect(navigation.replace).toHaveBeenCalledWith("/");
  });

  it("closes the account menu with Escape and returns focus to its button", () => {
    signInProfessor();
    wrap(<AppHeader variant="professor" current="lectures" />);
    const account = screen.getByRole("button", { name: label("shell.account.menu") });
    fireEvent.click(account);
    const signOut = screen.getByRole("menuitem", { name: label("shell.account.signOut") });
    signOut.focus();
    fireEvent.keyDown(signOut, { key: "Escape" });
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(account).toHaveFocus();
  });

  it("keeps language and theme in the account menu, not in the professor bar", () => {
    signInProfessor();
    wrap(<AppHeader variant="professor" current="lectures" />);
    expect(screen.queryByRole("combobox", { name: label("language.label") })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: label("theme.toggle") })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: label("shell.account.menu") }));
    const kazakh = screen.getByRole("menuitemradio", { name: "Қазақша" });
    expect(kazakh).toHaveFocus();
    fireEvent.keyDown(kazakh, { key: "ArrowDown" });
    const russian = screen.getByRole("menuitemradio", { name: "Русский" });
    expect(russian).toHaveFocus();
    fireEvent.keyDown(russian, { key: "End" });
    expect(screen.getByRole("menuitem", { name: label("shell.account.signOut") })).toHaveFocus();
    fireEvent.click(screen.getByRole("menuitemradio", { name: label("theme.dark") }));
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(screen.getByRole("menuitemradio", { name: label("theme.dark") })).toHaveAttribute("aria-checked", "true");
    fireEvent.click(russian);
    expect(screen.getByRole("menuitemradio", { name: "Русский" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("menuitem", { name: label("shell.account.signOut", "ru") })).toBeInTheDocument();
  });

  it("gives the minimal header one settings button for language and theme", () => {
    wrap(<AppHeader variant="minimal" />);
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    const settings = screen.getByRole("button", { name: label("settings.open") });
    fireEvent.click(settings);
    expect(screen.getByRole("menu", { name: label("settings.open") })).toBeInTheDocument();
    expect(screen.getAllByRole("menuitemradio")).toHaveLength(5);
    fireEvent.keyDown(screen.getAllByRole("menuitemradio")[0]!, { key: "Escape" });
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(settings).toHaveFocus();
  });

  it("lets a protected screen take over sign-out", () => {
    signInProfessor();
    const onSignOut = vi.fn();
    wrap(<AppHeader variant="professor" onSignOut={onSignOut} />);
    fireEvent.click(screen.getByRole("button", { name: label("shell.account.menu") }));
    fireEvent.click(screen.getByRole("menuitem", { name: label("shell.account.signOut") }));
    expect(onSignOut).toHaveBeenCalledOnce();
    expect(navigation.replace).not.toHaveBeenCalled();
  });

  it("offers the lecturer login on public pages, in Kazakh too", async () => {
    localStorage.setItem("daris.locale", "kk");
    wrap(<AppHeader variant="public" current="materials" />);
    expect(await screen.findByRole("link", { name: label("shell.nav.teacherLogin", "kk") })).toHaveAttribute("href", "/login");
    const nav = screen.getByRole("navigation", { name: label("nav.main", "kk") });
    expect(within(nav).getByRole("link", { name: label("shell.nav.materials", "kk") })).toHaveAttribute("aria-current", "page");
    // Privacy lives in the footer only, not in the main navigation.
    expect(within(nav).queryByRole("link", { name: label("shell.nav.privacy", "kk") })).not.toBeInTheDocument();
  });
});

describe("LectureTabs", () => {
  const lectureId = "11111111-1111-4111-8111-111111111111";

  it("leaves language and theme out of the public bar and offers them in the phone menu", () => {
    wrap(<AppHeader variant="public" current="home" />);
    expect(screen.queryByRole("combobox", { name: label("language.label") })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: label("theme.toggle") })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: label("nav.menu") }));
    const languages = screen.getByRole("group", { name: label("language.label") });
    fireEvent.click(within(languages).getByRole("button", { name: "Қазақша" }));
    expect(within(languages).getByRole("button", { name: "Қазақша" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("group", { name: label("theme.label", "kk") })).toBeInTheDocument();
  });

  it("keeps recommendations disabled until the lecture ends", () => {
    wrap(<LectureTabs lectureId={lectureId} current="live" status="live" />);
    expect(screen.getByRole("link", { name: label("shell.tabs.live") })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: label("shell.tabs.results") })).toHaveAttribute("href", `/summary/${lectureId}`);
    expect(screen.queryByRole("link", { name: label("shell.tabs.recs") })).not.toBeInTheDocument();
    const recs = screen.getByTitle(label("shell.tabs.afterEnd"));
    expect(recs).toHaveAttribute("aria-disabled", "true");
    expect(recs).toHaveTextContent(label("shell.tabs.recs"));
    expect(recs).toHaveTextContent(label("shell.tabs.afterEndShort"));
  });

  it("opens every tab after the lecture ends", () => {
    wrap(<LectureTabs lectureId={lectureId} current="results" status="ended" />);
    expect(screen.getByRole("link", { name: label("shell.tabs.recs") })).toHaveAttribute("href", `/brief/${lectureId}`);
    expect(screen.queryByTitle(label("shell.tabs.afterEnd"))).not.toBeInTheDocument();
  });
});
