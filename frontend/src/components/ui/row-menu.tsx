"use client";

import { MoreHorizontal } from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";

import { cn } from "@/lib/utils";

export type RowMenuItem =
  | { label: string; href: string; tone?: "default" }
  | { label: string; onSelect: () => void; tone?: "default" | "danger" };

/**
 * The ⋯ button at the end of a table row, with a short menu of the row's less frequent actions.
 * Opens on click, closes on Escape, a click outside or a choice; arrow keys move between items.
 */
export function RowMenu({ label, items, className }: { label: string; items: RowMenuItem[]; className?: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const first = root.current?.querySelector<HTMLElement>("[role='menuitem']");
    first?.focus();
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);

  function close(refocus = true) {
    setOpen(false);
    if (refocus) button.current?.focus();
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") { event.preventDefault(); close(); return; }
    if (event.key === "Tab") { setOpen(false); return; }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp" && event.key !== "Home" && event.key !== "End") return;
    event.preventDefault();
    const entries = [...(root.current?.querySelectorAll<HTMLElement>("[role='menuitem']") ?? [])];
    const at = entries.indexOf(document.activeElement as HTMLElement);
    const next = event.key === "Home" ? 0 : event.key === "End" ? entries.length - 1
      : (at + (event.key === "ArrowDown" ? 1 : -1) + entries.length) % entries.length;
    entries[next]?.focus();
  }

  const itemClass = "flex min-h-11 w-full items-center rounded-lg px-3 text-left text-sm outline-offset-[-2px] hover:bg-background focus-visible:bg-background";

  return (
    <div ref={root} className={cn("relative", className)} onKeyDown={open ? onKeyDown : undefined}>
      <button
        ref={button}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen((value) => !value)}
        className="grid size-10 place-items-center rounded-xl border border-border bg-surface text-foreground hover:bg-background"
      >
        <MoreHorizontal aria-hidden className="size-5" />
      </button>
      {open ? (
        <div
          id={id}
          role="menu"
          aria-label={label}
          className="absolute right-0 top-[calc(100%+6px)] z-30 min-w-56 rounded-xl border border-border bg-surface p-1.5 shadow-lift"
        >
          {items.map((item) => "href" in item ? (
            <Link key={item.label} role="menuitem" href={item.href} className={cn(itemClass, "text-foreground")} onClick={() => setOpen(false)}>
              {item.label}
            </Link>
          ) : (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              className={cn(itemClass, item.tone === "danger" ? "font-medium text-danger" : "text-foreground")}
              onClick={() => { close(false); item.onSelect(); }}
            >
              {item.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
