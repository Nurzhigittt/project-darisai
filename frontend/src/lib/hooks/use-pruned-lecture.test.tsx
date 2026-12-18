import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/components/ui/toast";
import { usePrunedLecture } from "@/lib/hooks/use-pruned-lecture";
import { I18nProvider } from "@/lib/i18n";
import * as prune from "@/lib/storage/prune";

const navigation = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => navigation }));

function Page() {
  usePrunedLecture("gone");
  return null;
}
const view = () => render(<I18nProvider><ToastProvider><Page /></ToastProvider></I18nProvider>);

beforeEach(() => {
  localStorage.clear(); localStorage.setItem("daris.locale", "en");
  navigation.replace.mockReset();
  vi.restoreAllMocks();
});

describe("usePrunedLecture", () => {
  it("leaves for My materials and says why when the lecture was deleted", async () => {
    vi.spyOn(prune, "pruneDeletedLectures").mockResolvedValue([{ lectureId: "gone", title: "Mechanics" }]);
    view();
    expect(await screen.findByText("“Mechanics” was deleted by the lecturer and removed from this device.")).toBeInTheDocument();
    expect(navigation.replace).toHaveBeenCalledWith("/materials");
  });

  it("stays on the page when nothing was removed", async () => {
    const check = vi.spyOn(prune, "pruneDeletedLectures").mockResolvedValue([]);
    view();
    await waitFor(() => expect(check).toHaveBeenCalledWith(["gone"]));
    expect(navigation.replace).not.toHaveBeenCalled();
  });
});
