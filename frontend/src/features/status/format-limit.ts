type Translate = (key: string, vars?: Record<string, string | number>) => string;

const SECONDS = new Set(["signal_cooldown_ms", "signal_bucket_ms"]);
const LAST_SECONDS = new Set(["ripple_window_ms", "ripple_active_window_ms"]);

function humanizeKey(key: string): string {
  const words = key.replace(/_(ms|hz|bytes)$/i, "").split("_").filter(Boolean);
  const text = words.join(" ");
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : key;
}

/** A readable label for a status limit; unknown keys fall back to their words, never raw snake_case. */
export function limitLabel(key: string, t: Translate): string {
  const dictionaryKey = `status.limit.${key}`;
  const label = t(dictionaryKey);
  return label === dictionaryKey ? humanizeKey(key) : label;
}

/** A readable value: units for times and sizes, words for modes, and entries for nested objects. */
export function limitValue(key: string, value: unknown, t: Translate, locale: string): string {
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  if (typeof value === "number" && Number.isFinite(value)) {
    if (SECONDS.has(key)) return t("status.value.seconds", { value: number.format(value / 1000) });
    if (LAST_SECONDS.has(key)) return t("status.value.lastSeconds", { value: number.format(value / 1000) });
    if (key.endsWith("_hz")) return t("status.value.perSecond", { value: number.format(value) });
    if (key.endsWith("_bytes")) return t("status.value.bytes", { value: number.format(value / 1024) });
    return number.format(value);
  }
  if (typeof value === "string") {
    const family = key === "axiom_llm_provider" ? "provider" : key === "axiom_retrieval_mode" ? "retrieval" : null;
    if (family) {
      const dictionaryKey = `status.${family}.${value}`;
      const label = t(dictionaryKey);
      if (label !== dictionaryKey) return label;
    }
    return value;
  }
  if (typeof value === "boolean") return t(value ? "status.value.on" : "status.value.off");
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).filter(([, item]) => item !== null && item !== undefined);
    if (entries.length === 0) return t("status.value.none");
    return entries
      .map(([name, item]) => `${humanizeKey(name)}: ${typeof item === "number" ? number.format(item) : String(item)}`)
      .join(", ");
  }
  return t("status.value.none");
}
