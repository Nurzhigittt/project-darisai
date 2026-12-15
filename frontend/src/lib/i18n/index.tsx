"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { dictionaries, locales, type Dictionary, type Locale } from "./dictionaries";

type I18nValue = {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (key: string, vars?: Record<string, string | number>) => string;
  /** A counted phrase: picks `key.one`, `key.few`, `key.many` or `key.other` for `count`. */
  tn: (key: string, count: number, vars?: Record<string, string | number>) => string;
};

const I18nContext = createContext<I18nValue | null>(null);

function detectLocale(): Locale {
  const stored = window.localStorage.getItem("daris.locale");
  if (stored && (locales as readonly string[]).includes(stored)) {
    return stored as Locale;
  }
  const browser = window.navigator.language.toLowerCase();
  if (browser.startsWith("ru")) return "ru";
  if (browser.startsWith("kk") || browser.startsWith("kz")) return "kk";
  return "en";
}

/** A plain preference cookie, so the server renders the reader's language on the first paint. */
function rememberLocale(locale: Locale): void {
  document.cookie = `daris.locale=${locale}; path=/; max-age=31536000; samesite=lax`;
}

function interpolate(template: string, vars?: Record<string, string | number>): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (_, key: string) =>
    String(vars[key] ?? `{${key}}`),
  );
}

export function I18nProvider({
  children,
  initialLocale = "en",
}: {
  children: ReactNode;
  /** The locale the server rendered with (from the preference cookie). */
  initialLocale?: Locale;
}) {
  const [locale, setLocaleState] = useState<Locale>(initialLocale);

  useEffect(() => {
    const detected = detectLocale();
    setLocaleState(detected);
    document.documentElement.lang = detected;
    rememberLocale(detected);
  }, []);

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    window.localStorage.setItem("daris.locale", next);
    document.documentElement.lang = next;
    rememberLocale(next);
  }, []);

  const value = useMemo<I18nValue>(() => {
    const dictionary: Dictionary = dictionaries[locale];
    const translate = (key: string, vars?: Record<string, string | number>) =>
      interpolate(dictionary[key] ?? dictionaries.en[key] ?? key, vars);
    const rules = new Intl.PluralRules(locale);
    return {
      locale,
      setLocale,
      t: translate,
      tn: (key, count, vars) => {
        const form = `${key}.${rules.select(count)}`;
        const chosen = dictionary[form] !== undefined ? form : `${key}.other`;
        return translate(chosen, { count, ...vars });
      },
    };
  }, [locale, setLocale]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  const value = useContext(I18nContext);
  if (!value) throw new Error("useI18n must be used within I18nProvider");
  return value;
}
