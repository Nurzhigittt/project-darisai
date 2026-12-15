import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { QRCodePanel } from "@/components/ui/qr-code-panel";
import { ToastProvider } from "@/components/ui/toast";
import { I18nProvider } from "@/lib/i18n";
import { dictionaries } from "@/lib/i18n/dictionaries";
import { ThemeProvider } from "@/lib/theme";

const label = (key: string) => dictionaries.en[key] ?? key;
const link = "https://daris.example/join/ABC123";

function renderPanel() {
  return render(
    <ThemeProvider><I18nProvider><ToastProvider>
      <QRCodePanel value={link} code="ABC123" title="Mechanics" />
    </ToastProvider></I18nProvider></ThemeProvider>,
  );
}

function mockClipboard(writeText: (text: string) => Promise<void>) {
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
}

describe("join link and join code copying", () => {
  beforeEach(() => { localStorage.clear(); localStorage.setItem("daris.locale", "en"); });

  it("copies the link and the code with separate buttons and messages", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    mockClipboard(writeText);
    renderPanel();

    fireEvent.click(await screen.findByRole("button", { name: label("common.copyLink") }));
    await waitFor(() => expect(writeText).toHaveBeenLastCalledWith(link));
    expect(await screen.findByRole("button", { name: label("common.linkCopied") })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: label("common.copyCode") })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: label("common.copyCode") }));
    await waitFor(() => expect(writeText).toHaveBeenLastCalledWith("ABC123"));
    expect(await screen.findByRole("button", { name: label("common.codeCopied") })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: label("common.copyLink") })).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledTimes(2);
  });

  it("labels the QR code in the reader's language and the code beside it", async () => {
    localStorage.setItem("daris.locale", "ru");
    renderPanel();
    expect(await screen.findByRole("img", { name: dictionaries.ru["prof.live.qrLabel"]!.replace("{title}", "Mechanics") })).toBeInTheDocument();
    expect(screen.getByTestId("join-code").previousElementSibling).toHaveTextContent(dictionaries.ru["prof.live.code"]!);
  });

  it("shows the text for manual copying when the clipboard is unavailable", async () => {
    mockClipboard(vi.fn().mockRejectedValue(new Error("denied")));
    renderPanel();

    fireEvent.click(await screen.findByRole("button", { name: label("common.copyCode") }));
    expect(await screen.findByText(label("common.copyFailed"))).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: label("common.codeCopied") })).not.toBeInTheDocument();
  });
});
