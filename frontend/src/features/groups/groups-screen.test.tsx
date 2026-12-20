import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/components/ui/toast";
import { GroupsScreen } from "@/features/groups/groups-screen";
import { I18nProvider } from "@/lib/i18n";
import { dictionaries } from "@/lib/i18n/dictionaries";
import { ThemeProvider } from "@/lib/theme";
import { json, signInProfessor, stubFetch } from "@/test/api-mocks";

const navigation = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => navigation }));

const label = (key: string) => dictionaries.en[key] ?? key;
const ui = () => <I18nProvider><ThemeProvider><ToastProvider><GroupsScreen /></ToastProvider></ThemeProvider></I18nProvider>;
const group = { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1", label: "IS-21", lecture_count: 2, created_at: "2026-11-01T12:00:00Z" };

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem("daris.locale", "en");
  navigation.replace.mockReset();
});
afterEach(() => { vi.unstubAllGlobals(); window.localStorage.clear(); });

describe("GroupsScreen", () => {
  it("lists the groups with their lecture counts and adds a new one", async () => {
    signInProfessor();
    const created = { ...group, id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3", label: "IS-23", lecture_count: 0 };
    const transport = stubFetch((_url, init) => init.method === "POST" ? json(created, 201) : json([group]));
    render(ui());
    expect((await screen.findByText("IS-21")).closest("li")).toHaveTextContent("2 lectures");
    fireEvent.change(screen.getByLabelText(label("groups.newLabel")), { target: { value: "  IS-23 " } });
    fireEvent.click(screen.getByRole("button", { name: label("groups.add") }));
    expect((await screen.findByText("IS-23", { selector: "li span span" })).closest("li")).toHaveTextContent("0 lectures");
    const post = transport.mock.calls.find(([, init]) => (init as RequestInit).method === "POST");
    expect(JSON.parse(String((post?.[1] as RequestInit).body))).toEqual({ label: "IS-23" });
  });

  it("asks for a name instead of sending an empty group", async () => {
    signInProfessor();
    const transport = stubFetch(() => json([]));
    render(ui());
    expect(await screen.findByText(label("groups.page.empty"))).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: label("groups.add") }));
    expect(await screen.findByText(label("groups.labelRequired"))).toBeInTheDocument();
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it("sends a visitor without a session to the login page", () => {
    const transport = stubFetch(() => json([]));
    render(ui());
    expect(navigation.replace).toHaveBeenCalledWith("/login");
    expect(transport).not.toHaveBeenCalled();
  });
});
