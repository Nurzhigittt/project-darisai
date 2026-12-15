import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { StudentLectureScreen } from "@/features/signal/student-lecture-screen";
import { I18nProvider } from "@/lib/i18n";
import { dictionaries } from "@/lib/i18n/dictionaries";
import { ThemeProvider } from "@/lib/theme";

const label = (key: string) => dictionaries.en[key] ?? key;

beforeEach(() => { window.localStorage.clear(); window.localStorage.setItem("daris.locale", "en"); });

describe("StudentLectureScreen without a pass on this device", () => {
  it("says the device has no pass instead of blaming a code nobody typed", async () => {
    render(<I18nProvider><ThemeProvider><StudentLectureScreen lectureId="00000000-0000-4000-8000-000000000001" /></ThemeProvider></I18nProvider>);
    expect(await screen.findByRole("heading", { level: 1, name: label("student.noPass.title") })).toBeInTheDocument();
    expect(screen.getByText(label("student.noPass.body"))).toBeInTheDocument();
    expect(screen.queryByText(label("join.invalid.body"))).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: label("join.cta") })).toHaveAttribute("href", "/#join");
  });
});
