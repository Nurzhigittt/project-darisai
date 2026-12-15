import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { InsightCard } from "@/features/brief/insight-card";
import type { Insight } from "@/lib/api/client";
import { I18nProvider } from "@/lib/i18n";
import { ThemeProvider } from "@/lib/theme";

function insight(id: string, headline: string, status: Insight["status"] = "pending_approval"): Insight {
  const now = new Date().toISOString();
  return {
    insight_id: id, lecture_id: "11111111-1111-4111-8111-111111111111", kind: "brief_next", audience: "professor",
    status, source: "manual", content: { headline, read_time_sec: 30, concepts: [], task: null },
    decision_reason: null, created_at: now, updated_at: now, decided_at: null,
  } as Insight;
}

function handlers() {
  return { onApprove: vi.fn(), onEdit: vi.fn(), onReject: vi.fn(), onPublish: vi.fn(), onHistory: vi.fn(), onRevoke: vi.fn() };
}

function renderCards(cards: Insight[], callbacks = handlers(), disabled = false) {
  render(<I18nProvider><ThemeProvider>{cards.map((card) => <InsightCard key={card.insight_id} insight={card} disabled={disabled} busy={null} {...callbacks} />)}</ThemeProvider></I18nProvider>);
  return callbacks;
}

beforeEach(() => { localStorage.clear(); localStorage.setItem("daris.locale", "en"); });

describe("InsightCard keys", () => {
  it("approves, edits and opens reject for the focused card only, by physical key", () => {
    const callbacks = renderCards([insight("a", "First")]);
    const card = screen.getByRole("article", { name: "First" });
    card.focus();
    fireEvent.keyDown(card, { code: "KeyA", key: "ф" });
    fireEvent.keyDown(card, { code: "KeyE", key: "у" });
    fireEvent.keyDown(card, { code: "KeyR", key: "к" });
    expect(callbacks.onApprove).toHaveBeenCalledTimes(1);
    expect(callbacks.onEdit).toHaveBeenCalledTimes(1);
    expect(callbacks.onReject).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: /Approve/ })).toHaveAttribute("aria-keyshortcuts", "A");
  });

  it("ignores keys typed into a field, with modifiers, while busy, or for actions the card does not offer", () => {
    const callbacks = renderCards([insight("a", "First", "approved")], handlers(), false);
    const card = screen.getByRole("article", { name: "First" });
    fireEvent.keyDown(card, { code: "KeyA" });
    fireEvent.keyDown(card, { code: "KeyE", ctrlKey: true });
    expect(callbacks.onApprove).not.toHaveBeenCalled();
    expect(callbacks.onEdit).not.toHaveBeenCalled();
    const input = document.createElement("input");
    card.appendChild(input);
    fireEvent.keyDown(input, { code: "KeyE" });
    expect(callbacks.onEdit).not.toHaveBeenCalled();
  });

  it("does nothing while the screen is busy", () => {
    const callbacks = renderCards([insight("a", "First")], handlers(), true);
    fireEvent.keyDown(screen.getByRole("article", { name: "First" }), { code: "KeyA" });
    expect(callbacks.onApprove).not.toHaveBeenCalled();
  });

  it("moves focus between cards with J and K and the arrow keys", () => {
    renderCards([insight("a", "First"), insight("b", "Second")]);
    const first = screen.getByRole("article", { name: "First" });
    const second = screen.getByRole("article", { name: "Second" });
    first.focus();
    fireEvent.keyDown(first, { code: "KeyJ" });
    expect(second).toHaveFocus();
    fireEvent.keyDown(second, { code: "ArrowUp" });
    expect(first).toHaveFocus();
    fireEvent.keyDown(first, { code: "KeyK" });
    expect(first).toHaveFocus();
  });
});
