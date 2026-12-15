import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { Sheet } from "@/components/ui/sheet";
import { I18nProvider } from "@/lib/i18n";
import { dictionaries } from "@/lib/i18n/dictionaries";

beforeEach(() => {
  localStorage.clear();
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
    configurable: true, value: function (this: HTMLDialogElement) { this.setAttribute("open", ""); },
  });
  Object.defineProperty(HTMLDialogElement.prototype, "close", {
    configurable: true, value: function (this: HTMLDialogElement) { this.removeAttribute("open"); },
  });
});

function renderSheet(locale: "en" | "kk", side?: "auto" | "right" | "bottom") {
  localStorage.setItem("daris.locale", locale);
  const onClose = vi.fn();
  render(
    <I18nProvider>
      <Sheet open onClose={onClose} title="History" side={side}>
        <p>Body</p>
      </Sheet>
    </I18nProvider>,
  );
  return onClose;
}

describe("Sheet", () => {
  it("labels its close controls in the reader's language", () => {
    renderSheet("kk");
    const close = dictionaries.kk["common.close"];
    expect(screen.getAllByRole("button", { name: close })).toHaveLength(2);
    expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
  });

  it("repeats close at the bottom, in thumb reach, when the sheet can rise from the bottom", () => {
    const onClose = renderSheet("en");
    const buttons = screen.getAllByRole("button", { name: dictionaries.en["common.close"] });
    expect(buttons).toHaveLength(2);
    fireEvent.click(buttons[1] as HTMLElement);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("keeps a single close button when docked to the side", () => {
    renderSheet("en", "right");
    expect(screen.getAllByRole("button", { name: dictionaries.en["common.close"] })).toHaveLength(1);
  });
});
