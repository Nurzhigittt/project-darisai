"use client";

import { ChevronDown } from "lucide-react";

import { locales, type Locale } from "@/lib/i18n/dictionaries";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const labels: Record<Locale, string> = { en: "EN", ru: "RU", kk: "KK" };

export function LanguageSwitcher({ className }: { className?: string }) {
  const { locale, setLocale, t } = useI18n();
  return (
    <label className={cn("relative inline-flex items-center", className)}>
      <span className="sr-only">{t("language.label")}</span>
      <select
        value={locale}
        onChange={(event) => setLocale(event.target.value as Locale)}
        className="min-h-11 w-[72px] cursor-pointer appearance-none rounded-xl border border-border bg-surface py-2 pl-3 pr-7 text-sm font-semibold text-foreground hover:bg-primary-soft/60"
      >
        {locales.map((item) => (
          <option key={item} value={item} className="bg-surface text-foreground">
            {labels[item]}
          </option>
        ))}
      </select>
      <ChevronDown aria-hidden className="pointer-events-none absolute right-2.5 size-3.5 text-muted" />
    </label>
  );
}
