"use client";

import Link from "next/link";

import { LOCALE_NAMES } from "@/components/preferences-menu";
import { Logo } from "@/components/ui/logo";
import { useI18n } from "@/lib/i18n";
import { useTheme } from "@/lib/theme";

const githubUrl = process.env.NEXT_PUBLIC_GITHUB_URL ?? "https://github.com/Nurzhigittt/project-darisai";

const choice =
  "min-h-11 text-xs font-normal underline-offset-4 hover:text-foreground hover:underline aria-pressed:font-semibold aria-pressed:text-foreground";

/**
 * The one footer of the app, landing included: links, the prototype caution, and for
 * visitors without an account the language and the theme (lecturers have them in the
 * account menu).
 */
export function SiteFooter() {
  const { t, locale, setLocale } = useI18n();
  const { theme, setTheme } = useTheme();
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
        <div className="flex flex-wrap items-center gap-x-6 font-sans">
          <div role="group" aria-label={t("language.label")} className="flex flex-wrap gap-x-4">
            {LOCALE_NAMES.map(({ value, label }) => (
              <button key={value} type="button" lang={value} aria-pressed={locale === value} onClick={() => setLocale(value)} className={choice}>
                {label}
              </button>
            ))}
          </div>
          <span aria-hidden className="h-4 w-px bg-border" />
          <div role="group" aria-label={t("theme.label")} className="flex flex-wrap gap-x-4">
            {(["light", "dark"] as const).map((value) => (
              <button key={value} type="button" aria-pressed={theme === value} onClick={() => setTheme(value)} className={choice}>
                {t(value === "light" ? "theme.light" : "theme.dark")}
              </button>
            ))}
          </div>
        </div>
      </div>
    </footer>
  );
}
