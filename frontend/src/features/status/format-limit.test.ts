import { describe, expect, it } from "vitest";

import { dictionaries } from "@/lib/i18n/dictionaries";

import { limitLabel, limitValue } from "./format-limit";

const t = (key: string, vars?: Record<string, string | number>) =>
  (dictionaries.en[key] ?? key).replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));

describe("status limit formatting", () => {
  it("never prints raw object or snake_case values", () => {
    expect(limitValue("axiom_llm_usage", {}, t, "en")).toBe("None yet");
    expect(limitValue("axiom_llm_usage", { requests: 3, tokens_out: 1200 }, t, "en")).toBe("Requests: 3, Tokens out: 1,200");
    expect(limitLabel("some_new_limit_ms", t)).toBe("Some new limit");
  });

  it("explains the AI provider in plain words, including the test fake", () => {
    expect(limitLabel("axiom_llm_provider", t)).toBe("AI text generation");
    expect(limitValue("axiom_llm_provider", "fake", t, "en")).toMatch(/^Test mode/);
    expect(limitValue("axiom_llm_provider", "disabled", t, "en")).toBe("Off");
  });

  it("adds units to times and rates", () => {
    expect(limitValue("signal_cooldown_ms", 15000, t, "en")).toBe("15 s");
    expect(limitValue("ripple_window_ms", 20000, t, "en")).toBe("last 20 s");
    expect(limitValue("ripple_broadcast_max_hz", 2, t, "en")).toBe("up to 2 per second");
    expect(limitValue("ws_max_message_bytes", 4096, t, "en")).toBe("4 KB");
  });
});
