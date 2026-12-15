"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";

import { useI18n } from "@/lib/i18n";
import { ROUTE_TITLES } from "@/lib/i18n/meta";

const BRAND = "DärisAI";

// A page's own title (the 404 sets one) wins over the route default from the provider.
let pageTitle: string | null = null;

/**
 * Server metadata cannot know the reader's language, which lives on the device.
 * This keeps the tab title in the chosen language once the page is interactive.
 * A page can pass `titleKey`, or `text` already in the reader's language (a lecture
 * name with its state), to override the route's default.
 *
 * Next streams the server's English title into the head after hydration, so the
 * title is put back whenever the head changes, not only once on mount.
 */
export function DocumentTitle({ titleKey, text }: { titleKey?: string; text?: string }) {
  const pathname = usePathname() ?? "/";
  const { t } = useI18n();
  useEffect(() => {
    const key = titleKey ?? ROUTE_TITLES.find(([pattern]) => pattern.test(pathname))?.[1];
    const own = text ? `${text} · ${BRAND}` : key ? `${t(key)} · ${BRAND}` : `${BRAND} — ${t("meta.home")}`;
    const overrides = Boolean(titleKey || text);
    if (overrides) pageTitle = own;
    const apply = () => {
      const wanted = pageTitle ?? own;
      if (document.title !== wanted) document.title = wanted;
    };
    apply();
    const observer = typeof MutationObserver === "undefined" ? null : new MutationObserver(apply);
    observer?.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => {
      observer?.disconnect();
      if (overrides && pageTitle === own) pageTitle = null;
    };
  }, [pathname, t, text, titleKey]);
  return null;
}
