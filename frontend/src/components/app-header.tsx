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
  ShieldCheck,
  X,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { IconButton } from "@/components/ui/icon-button";
import { LanguageSwitcher } from "@/components/ui/language-switcher";
import { Logo } from "@/components/ui/logo";
import { ThemeSwitcher } from "@/components/ui/theme-switcher";
import { getProfessorSession } from "@/lib/auth/professor";
import { useProfessorSession } from "@/lib/hooks/use-professor-session";
import { useI18n } from "@/lib/i18n";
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
 * control. Public pages show Home, My materials and Privacy; professor pages show
 * Lectures and Courses with an account menu. Lecture screens for students use the
 * minimal variant, which keeps only the logo, language and theme.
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
          <LanguageSwitcher />
          <ThemeSwitcher />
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
    { id: "privacy", href: "/privacy", label: t("shell.nav.privacy"), icon: <ShieldCheck aria-hidden className="size-4" /> },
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
          {/* Language stays in the bar on phones: a first visit is often in the wrong one. */}
          <LanguageSwitcher />
          <ThemeSwitcher />
          <Link
            href={account.href}
            className="ml-1 hidden min-h-11 items-center rounded-xl border border-control bg-surface px-4 text-sm font-semibold hover:bg-primary-soft/60 lg:inline-flex"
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
        </nav>
      ) : null}
    </header>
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
        <div className="flex items-center gap-1.5">
          <div className="hidden items-center gap-1.5 sm:flex">
            <LanguageSwitcher />
            <ThemeSwitcher />
          </div>
          <AccountMenu onSignOut={onSignOut} />
        </div>
      </div>
    </header>
  );
}

function initialsOf(name: string): string {
  const letters = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? "");
  return letters.join("") || "?";
}

export function AccountMenu({ onSignOut }: { onSignOut?: () => void }) {
  const { t } = useI18n();
  const { signOut } = useProfessorSession();
  const [name, setName] = useState("");
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setName(getProfessorSession()?.name ?? "");
  }, []);

  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);

  return (
    <div
      ref={root}
      className="relative"
      onKeyDown={(event) => {
        if (event.key === "Escape" && open) {
          event.preventDefault();
          setOpen(false);
          button.current?.focus();
        }
      }}
    >
      <button
        ref={button}
        type="button"
        aria-label={t("shell.account.menu")}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="inline-flex min-h-11 items-center gap-2 rounded-xl px-1 hover:bg-primary-soft/60 md:pr-2.5"
      >
        <span aria-hidden className="grid size-9 place-items-center rounded-full bg-primary-soft text-sm font-semibold text-primary-strong">
          {initialsOf(name)}
        </span>
        <span className="hidden max-w-44 truncate text-sm font-semibold md:inline">{name}</span>
        <ChevronDown aria-hidden className="hidden size-4 text-muted md:block" />
      </button>
      {open ? (
        <div
          role="menu"
          aria-label={t("shell.account.menu")}
          className="absolute right-0 top-[calc(100%+8px)] z-50 w-64 rounded-2xl border border-border bg-surface p-1.5 shadow-lift"
        >
          {name ? <p className="truncate px-3 pb-1.5 pt-1 text-sm text-muted md:hidden">{name}</p> : null}
          <div className="flex items-center gap-1 px-1 pb-1 sm:hidden">
            <LanguageSwitcher />
            <ThemeSwitcher />
          </div>
          <Link
            role="menuitem"
            href="/privacy"
            className="flex min-h-11 items-center gap-3 rounded-xl px-3 hover:bg-primary-soft/60"
          >
            <ShieldCheck aria-hidden className="size-4" />
            {t("shell.account.privacy")}
          </Link>
          <div aria-hidden className="mx-1 my-1 h-px bg-border" />
          <button
            role="menuitem"
            type="button"
            onClick={() => {
              setOpen(false);
              if (onSignOut) onSignOut();
              else signOut();
            }}
            className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left font-semibold text-primary hover:bg-primary-soft/60"
          >
            <LogOut aria-hidden className="size-4" />
            {t("shell.account.signOut")}
          </button>
        </div>
      ) : null}
    </div>
  );
}
