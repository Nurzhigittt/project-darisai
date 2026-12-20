import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LectureRedirect } from "@/features/professor/lecture-redirect";
import { I18nProvider } from "@/lib/i18n";
import { dictionaries } from "@/lib/i18n/dictionaries";
import { ThemeProvider } from "@/lib/theme";
import { apiFailure, json, signInProfessor, stubFetch } from "@/test/api-mocks";

const navigation = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => navigation }));

const id = "11111111-1111-4111-8111-111111111111";
const ui = () => <I18nProvider><ThemeProvider><LectureRedirect lectureId={id} /></ThemeProvider></I18nProvider>;

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem("daris.locale", "en");
  navigation.replace.mockReset();
});
afterEach(() => { vi.unstubAllGlobals(); window.localStorage.clear(); });

describe("LectureRedirect", () => {
  it.each([["scheduled", "live"], ["live", "live"], ["paused", "live"], ["ended", "results"]])(
    "opens a %s lecture on its %s tab", async (status, tab) => {
      signInProfessor();
      stubFetch(() => json({ lecture_id: id, status }));
      render(ui());
      await waitFor(() => expect(navigation.replace).toHaveBeenCalledWith(`/lectures/${id}/${tab}`));
    });

  it("says a missing lecture is missing and leads back to the list", async () => {
    signInProfessor();
    stubFetch(() => apiFailure(404));
    render(ui());
    expect(await screen.findByRole("link", { name: dictionaries.en["prof.live.backToLectures"] }))
      .toHaveAttribute("href", "/lectures");
  });
});
