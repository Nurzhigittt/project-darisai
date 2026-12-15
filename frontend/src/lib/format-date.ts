import type { Locale } from "@/lib/i18n/dictionaries";

/**
 * Browsers ship incomplete Kazakh calendar data: `month: "short"` renders as "M12".
 * Kazakh dates are therefore assembled from these names; English uses day-month order.
 */
const KK_MONTHS = [
  "қаңтар", "ақпан", "наурыз", "сәуір", "мамыр", "маусым",
  "шілде", "тамыз", "қыркүйек", "қазан", "қараша", "желтоқсан",
];

const INTL_LOCALE: Record<Locale, string> = { en: "en-GB", ru: "ru-RU", kk: "kk-KZ" };

type Options = { year?: boolean; time?: boolean };

function valid(value: Date | string | number): Date | null {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
}

function clock(date: Date, locale: Locale): string {
  return new Intl.DateTimeFormat(INTL_LOCALE[locale], { hour: "2-digit", minute: "2-digit", hour12: false }).format(date);
}

/** "15 Dec", "15 дек.", "15 желтоқсан"; with `year` and `time` when asked. Empty for invalid input. */
export function formatDate(value: Date | string | number, locale: Locale, options: Options = {}): string {
  const date = valid(value);
  if (!date) return "";
  let text: string;
  if (locale === "kk") {
    text = `${date.getDate()} ${KK_MONTHS[date.getMonth()]}`;
    if (options.year) text = `${date.getFullYear()} ж. ${text}`;
  } else {
    text = new Intl.DateTimeFormat(INTL_LOCALE[locale], {
      day: "numeric",
      month: "short",
      ...(options.year ? { year: "numeric" } : {}),
    }).format(date);
  }
  return options.time ? `${text}, ${clock(date, locale)}` : text;
}

/** "14:05" in every locale. */
export function formatTime(value: Date | string | number, locale: Locale): string {
  const date = valid(value);
  return date ? clock(date, locale) : "";
}
