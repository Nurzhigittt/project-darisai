"use client";

import type { ReactNode } from "react";

import { DocumentTitle } from "@/components/document-title";
import { ToastProvider } from "@/components/ui/toast";
import { I18nProvider } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n/dictionaries";
import { ThemeProvider, type Theme } from "@/lib/theme";

export function Providers({
  children,
  initialLocale,
  initialTheme,
}: {
  children: ReactNode;
  initialLocale?: Locale;
  initialTheme?: Theme;
}) {
  return (
    <ThemeProvider initialTheme={initialTheme}>
      <I18nProvider initialLocale={initialLocale}>
        <ToastProvider>
          <DocumentTitle />
          {children}
        </ToastProvider>
      </I18nProvider>
    </ThemeProvider>
  );
}
