"use client";

import {
  BookOpen,
  ChevronDown,
  FolderOpen,
  Home,
  List,
  LogIn,
  LogOut,
  Menu,
  X,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { LOCALE_NAMES, MenuPopover, PreferenceItems, PreferencesMenu } from "@/components/preferences-menu";
import { IconButton } from "@/components/ui/icon-button";
import { Logo } from "@/components/ui/logo";
import { getProfessorSession } from "@/lib/auth/professor";
import { useProfessorSession } from "@/lib/hooks/use-professor-session";
import { useI18n } from "@/lib/i18n";
import { useTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";

export type PublicSection = "home" | "materials" | "privacy";
export type ProfessorSection = "lectures" | "courses";

type Item = { id: string; href: string; label: string; icon: ReactNode };

type AppHeaderProps =
  | { variant: "public"; current?: PublicSection | null }
  | {
      variant: "professor";
      current?: ProfessorSection | null;
      /** A screen holding protected data passes its own sign-out so it can abort reads first. */
      onSignOut?: () => void;
    }
  | { variant: "minimal"; logoHref?: string; trailing?: ReactNode; className?: string };

/**
 * The one header of the app: a plain white bar with the sections in a mint segmented
 * control. Public pages show Home and My materials; their language and theme live in the
 * footer. Professor pages show Lectures and Courses, with language and theme inside the
 * account menu. Lecture screens for students use the minimal variant: the logo and one
 * settings button that holds language and theme.
 */
export function AppHeader(props: AppHeaderProps) {
  if (props.variant === "professor") {
    return <ProfessorHeader current={props.current ?? null} onSignOut={props.onSignOut} />;
  }
  if (props.variant === "public") return <PublicHeader current={props.current ?? null} />;
  return (
    <header className={cn("app-header", props.className)}>
      <div className="container-page flex items-center justify-between gap-3">
        <Logo href={props.logoHref ?? "/"} />
        <div className="flex items-center gap-1.5">
          <PreferencesMenu />
          {props.trailing}
        </div>
      </div>
    </header>
  );
}

function SegmentedNav({
  items,
  current,
  label,
  className,
}: {
  items: Item[];
  current: string | null;
  label: string;
  className?: string;
}) {
  return (
    <nav aria-label={label} className={cn("app-segmented", className)}>
      {items.map((item) => (
        <Link key={item.id} href={item.href} aria-current={item.id === current ? "page" : undefined}>
          {item.icon}
          {item.label}
        </Link>
      ))}
    </nav>
  );
}

function PublicHeader({ current }: { current: PublicSection | null }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  // A signed-in lecturer reading a public page is offered their lectures, not the login.
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => {
    setSignedIn(getProfessorSession() !== null);
  }, []);
  const account = signedIn
    ? { id: "account", href: "/professor", label: t("shell.nav.myLectures"), icon: <List aria-hidden className="size-4" /> }
    : { id: "login", href: "/login", label: t("shell.nav.teacherLogin"), icon: <LogIn aria-hidden className="size-4" /> };
  const items: Item[] = [
    { id: "home", href: "/", label: t("shell.nav.home"), icon: <Home aria-hidden className="size-4" /> },
    { id: "materials", href: "/materials", label: t("shell.nav.materials"), icon: <FolderOpen aria-hidden className="size-4" /> },
  ];
  return (
    <header
      className="app-header"
      onKeyDown={(event) => {
        if (event.key === "Escape" && open) {
          event.preventDefault();
          setOpen(false);
          menuButton.current?.focus();
        }
      }}
    >
      <div className="container-page flex items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-6">
          <Logo compact="narrow" />
          <SegmentedNav items={items} current={current} label={t("nav.main")} className="hidden lg:inline-flex" />
        </div>
        <div className="flex items-center gap-1.5">
          <Link
            href={account.href}
            className="hidden min-h-11 items-center rounded-xl border border-control bg-surface px-4 text-sm font-semibold hover:bg-primary-soft/60 lg:inline-flex"
          >
            {account.label}
          </Link>
          <IconButton
            ref={menuButton}
            label={t(open ? "nav.closeMenu" : "nav.menu")}
            className="rounded-xl border border-border lg:hidden"
            aria-expanded={open}
            aria-controls="mobile-navigation"
            onClick={() => setOpen((value) => !value)}
          >
            {open ? <X aria-hidden className="size-5" /> : <Menu aria-hidden className="size-5" />}
          </IconButton>
        </div>
      </div>
      {open ? (
        <nav id="mobile-navigation" aria-label={t("nav.main")} className="border-t border-border bg-surface px-5 py-4 lg:hidden">
          <ul className="grid gap-1 font-semibold">
            {[...items, account].map((item) => (
              <li key={item.id}>
                <Link
                  href={item.href}
                  onClick={() => setOpen(false)}
                  aria-current={item.id === current ? "page" : undefined}
                  className="flex min-h-11 items-center gap-3 rounded-xl px-3 aria-[current=page]:bg-background"
                >
                  {item.icon}
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
          {/* On a phone the footer is far away: the menu repeats its language and theme. */}
          <div className="mt-3 border-t border-border pt-3">
            <FooterlessPreferences />
          </div>
        </nav>
      ) : null}
    </header>
  );
}

/** Language and theme as plain toggle buttons, for the phone menu of public pages. */
function FooterlessPreferences() {
  const { t, locale, setLocale } = useI18n();
  const { theme, setTheme } = useTheme();
  const chip =
    "min-h-11 rounded-xl px-3 text-sm font-medium hover:bg-primary-soft/60 aria-pressed:bg-background aria-pressed:font-semibold";
  return (
    <div className="grid gap-2">
      <div role="group" aria-label={t("language.label")} className="flex flex-wrap gap-1">
        {LOCALE_NAMES.map(({ value, label }) => (
          <button key={value} type="button" lang={value} aria-pressed={locale === value} onClick={() => setLocale(value)} className={chip}>
            {label}
          </button>
        ))}
      </div>
      <div role="group" aria-label={t("theme.label")} className="flex flex-wrap gap-1">
        {(["light", "dark"] as const).map((value) => (
          <button key={value} type="button" aria-pressed={theme === value} onClick={() => setTheme(value)} className={chip}>
            {t(value === "light" ? "theme.light" : "theme.dark")}
          </button>
        ))}
      </div>
    </div>
  );
}

function ProfessorHeader({
  current,
  onSignOut,
}: {
  current: ProfessorSection | null;
  onSignOut?: () => void;
}) {
  const { t } = useI18n();
  const items: Item[] = [
    { id: "lectures", href: "/professor", label: t("shell.nav.lectures"), icon: <List aria-hidden className="size-4" /> },
    { id: "courses", href: "/courses", label: t("shell.nav.courses"), icon: <BookOpen aria-hidden className="size-4" /> },
  ];
  return (
    <header className="app-header">
      <div className="container-page flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3 sm:gap-6">
          <Logo href="/professor" compact />
          <SegmentedNav items={items} current={current} label={t("nav.main")} />
        </div>
        <AccountMenu onSignOut={onSignOut} />
      </div>
    </header>
  );
}

/** A neutral head-and-shoulders mark in the brand's rose and berry, the same for every lecturer. */
function Silhouette() {
  return (
    <svg aria-hidden viewBox="0 0 36 36" className="size-9 shrink-0 rounded-full">
      <circle cx="18" cy="18" r="18" className="fill-primary-soft" />
      <circle cx="18" cy="14.5" r="6" className="fill-primary/80" />
      <path d="M6.5 32.5c1.4-6.2 6-9.5 11.5-9.5s10.1 3.3 11.5 9.5A17.9 17.9 0 0 1 18 36a17.9 17.9 0 0 1-11.5-3.5Z" className="fill-primary/80" />
    </svg>
  );
}

export function AccountMenu({ onSignOut }: { onSignOut?: () => void }) {
  const { t } = useI18n();
  const { signOut } = useProfessorSession();
  const [name, setName] = useState("");

  useEffect(() => {
    setName(getProfessorSession()?.name ?? "");
  }, []);

  return (
    <MenuPopover
      label={t("shell.account.menu")}
      triggerClassName="inline-flex min-h-11 items-center gap-2 rounded-xl px-1 hover:bg-primary-soft/60 md:pr-2.5"
      trigger={
        <>
          <Silhouette />
          <span className="hidden max-w-44 truncate text-sm font-semibold md:inline">{name}</span>
          <ChevronDown aria-hidden className="hidden size-4 text-muted md:block" />
        </>
      }
    >
      {(close) => (
        <>
          {name ? <p className="truncate px-3 pb-1.5 pt-1 text-sm font-semibold">{name}</p> : null}
          <PreferenceItems idPrefix="account" />
          <div aria-hidden className="mx-1 my-1 h-px bg-border" />
          <button
            role="menuitem"
            type="button"
            onClick={() => {
              close();
              if (onSignOut) onSignOut();
              else signOut();
            }}
            className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left font-semibold text-primary hover:bg-primary-soft/60"
          >
            <LogOut aria-hidden className="size-4" />
            {t("shell.account.signOut")}
          </button>
        </>
      )}
    </MenuPopover>
  );
}
