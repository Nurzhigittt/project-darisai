"use client";

import { Check, Moon, Settings2, Sun } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

import { useI18n } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n/dictionaries";
import { useTheme, type Theme } from "@/lib/theme";
import { cn } from "@/lib/utils";

/** Each language named in itself, so a visitor finds theirs without reading the current one. */
export const LOCALE_NAMES: readonly { value: Locale; label: string }[] = [
  { value: "kk", label: "Қазақша" },
  { value: "ru", label: "Русский" },
  { value: "en", label: "English" },
];

const ITEM_SELECTOR = '[role="menuitem"], [role="menuitemradio"]';

const itemClass =
  "flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-medium outline-offset-[-2px] hover:bg-primary-soft/60 aria-checked:font-semibold";

/**
 * A button that opens a small menu: focus moves to the first item, arrow keys walk the items,
 * Escape and a click outside close it and return focus to the button.
 */
export function MenuPopover({
  label,
  trigger,
  triggerClassName,
  children,
}: {
  label: string;
  trigger: ReactNode;
  triggerClassName?: string;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    panel.current?.querySelector<HTMLElement>(ITEM_SELECTOR)?.focus();
    const close = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);

  function closeAndReturn() {
    setOpen(false);
    button.current?.focus();
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (!open) return;
    if (event.key === "Escape") {
      event.preventDefault();
      closeAndReturn();
      return;
    }
    if (event.key === "Tab") {
      setOpen(false);
      return;
    }
    const keys = ["ArrowDown", "ArrowUp", "Home", "End"];
    if (!keys.includes(event.key) || !panel.current) return;
    event.preventDefault();
    const items = Array.from(panel.current.querySelectorAll<HTMLElement>(ITEM_SELECTOR));
    const index = items.indexOf(document.activeElement as HTMLElement);
    const next =
      event.key === "Home" ? 0
        : event.key === "End" ? items.length - 1
          : event.key === "ArrowDown" ? (index + 1) % items.length
            : (index - 1 + items.length) % items.length;
    items[next]?.focus();
  }

  return (
    <div ref={root} className="relative" onKeyDown={onKeyDown}>
      <button
        ref={button}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className={triggerClassName}
      >
        {trigger}
      </button>
      {open ? (
        <div
          ref={panel}
          role="menu"
          aria-label={label}
          className="absolute right-0 top-[calc(100%+8px)] z-50 w-64 rounded-2xl border border-border bg-surface p-1.5 shadow-lift"
        >
          {children(() => setOpen(false))}
        </div>
      ) : null}
    </div>
  );
}

function GroupLabel({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p id={id} className="px-3 pb-1 pt-2 text-xs font-medium text-muted">
      {children}
    </p>
  );
}

/** Language and theme as radio items, for use inside a MenuPopover. Picking one keeps the menu open. */
export function PreferenceItems({ idPrefix }: { idPrefix: string }) {
  const { t, locale, setLocale } = useI18n();
  const { theme, setTheme } = useTheme();
  const themes: { value: Theme; label: string; icon: ReactNode }[] = [
    { value: "light", label: t("theme.light"), icon: <Sun aria-hidden className="size-4" /> },
    { value: "dark", label: t("theme.dark"), icon: <Moon aria-hidden className="size-4" /> },
  ];
  return (
    <>
      <div role="group" aria-labelledby={`${idPrefix}-language`}>
        <GroupLabel id={`${idPrefix}-language`}>{t("language.label")}</GroupLabel>
        {LOCALE_NAMES.map(({ value, label }) => (
          <button
            key={value}
            type="button"
            role="menuitemradio"
            aria-checked={locale === value}
            lang={value}
            onClick={() => setLocale(value)}
            className={itemClass}
          >
            <span className="flex-1">{label}</span>
            {locale === value ? <Check aria-hidden className="size-4 text-primary" /> : null}
          </button>
        ))}
      </div>
      <div aria-hidden className="mx-1 my-1 h-px bg-border" />
      <div role="group" aria-labelledby={`${idPrefix}-theme`}>
        <GroupLabel id={`${idPrefix}-theme`}>{t("theme.label")}</GroupLabel>
        {themes.map(({ value, label, icon }) => (
          <button
            key={value}
            type="button"
            role="menuitemradio"
            aria-checked={theme === value}
            onClick={() => setTheme(value)}
            className={itemClass}
          >
            {icon}
            <span className="flex-1">{label}</span>
            {theme === value ? <Check aria-hidden className="size-4 text-primary" /> : null}
          </button>
        ))}
      </div>
    </>
  );
}

/** One quiet button in place of a language select and a theme toggle, for headers without an account. */
export function PreferencesMenu({ className }: { className?: string }) {
  const { t } = useI18n();
  return (
    <MenuPopover
      label={t("settings.open")}
      triggerClassName={cn(
        "grid size-11 place-items-center rounded-xl border border-border bg-surface text-foreground hover:bg-primary-soft/60",
        className,
      )}
      trigger={<Settings2 aria-hidden className="size-5" />}
    >
      {() => <PreferenceItems idPrefix="prefs" />}
    </MenuPopover>
  );
}
