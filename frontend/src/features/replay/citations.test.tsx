import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { Citations } from "@/features/replay/citations";
import type { Citation } from "@/lib/api/client";
import { I18nProvider } from "@/lib/i18n";
import { formatOffset } from "@/lib/utils";

const transcript: Citation = {
  kind: "transcript", segment_id: "seg-1", start_ms: 65_000, end_ms: 92_000, quote: "Entropy measures uncertainty.",
};
const document: Citation = {
  kind: "document", segment_id: "seg-2", material_id: "mat-1", page: 12, quote: "A tensor is a multilinear map.",
};

function renderCitations(citations: Citation[], locale: string) {
  window.localStorage.setItem("daris.locale", locale);
  return render(<I18nProvider><Citations citations={citations} /></I18nProvider>);
}

beforeEach(() => window.localStorage.clear());

describe("Citations", () => {
  it("renders the time range for a transcript citation", () => {
    renderCitations([transcript], "en");
    expect(screen.getByText(`${formatOffset(65_000)}–${formatOffset(92_000)}`)).toBeTruthy();
  });

  it('renders "PDF · p. 12" for a document citation in English and never a file name', () => {
    renderCitations([document], "en");
    expect(screen.getByText("PDF · p. 12")).toBeTruthy();
    expect(screen.queryByText(/\.pdf/i)).toBeNull();
  });

  it('titles a mixed list "Source quotes", not transcript quotes', () => {
    renderCitations([transcript, document], "en");
    expect(screen.getByText("Source quotes (2)")).toBeTruthy();
  });

  it("renders the RU and KK page labels", async () => {
    const ru = renderCitations([document], "ru");
    expect(await screen.findByText("PDF · стр. 12")).toBeTruthy();
    ru.unmount();
    renderCitations([document], "kk");
    expect(await screen.findByText("PDF · 12-бет")).toBeTruthy();
  });
});
