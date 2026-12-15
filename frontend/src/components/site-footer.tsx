"use client";

import Link from "next/link";

import { Logo } from "@/components/ui/logo";
import { useI18n } from "@/lib/i18n";

const githubUrl = process.env.NEXT_PUBLIC_GITHUB_URL ?? "https://github.com/Nurzhigittt/project-darisai";

// Each language named in itself, so a visitor finds theirs without reading the current one.
const LOCALES = [
  { value: "kk", label: "Қазақша" },
  { value: "ru", label: "Русский" },
  { value: "en", label: "English" },
] as const;

/** The one footer of the app, landing included: links, the prototype caution and the languages. */
export function SiteFooter() {
  const { t, locale, setLocale } = useI18n();
  return (
    <footer className="app-footer">
      <div className="container-page flex flex-col justify-between gap-8 py-10 lg:flex-row">
        <div className="shrink-0">
          <Logo />
          <p className="mt-3 max-w-xs text-xs leading-6 text-muted">{t("footer.tagline")}</p>
        </div>
        <nav aria-label={t("footer.product")} className="flex flex-wrap items-start gap-x-6 gap-y-3 text-xs font-medium">
          <Link href="/materials" className="py-3">{t("materials.title")}</Link>
          <Link href="/#join" className="py-3">{t("nav.join")}</Link>
          <Link href="/login" className="py-3">{t("nav.teach")}</Link>
          <Link href="/privacy" className="py-3">{t("nav.privacy")}</Link>
          <a href={githubUrl} target="_blank" rel="noreferrer" className="py-3">{t("footer.github")}</a>
        </nav>
      </div>
      <div className="container-page flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2 border-t border-border py-3 text-xs text-muted">
        <span>© {new Date().getFullYear()} DärisAI</span>
        <p className="max-w-xl">{t("footer.caution")}</p>
        <nav aria-label={t("language.label")} className="flex flex-wrap gap-x-4 font-sans">
          {LOCALES.map(({ value, label }) => (
            <button
              key={value}
              type="button"
              lang={value}
              aria-pressed={locale === value}
              onClick={() => setLocale(value)}
              className="min-h-11 text-xs font-normal underline-offset-4 hover:text-foreground hover:underline aria-pressed:font-semibold aria-pressed:text-foreground"
            >
              {label}
            </button>
          ))}
        </nav>
      </div>
    </footer>
  );
}
