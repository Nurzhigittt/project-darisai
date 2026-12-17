"use client";

import { ChevronDown, CircleHelp } from "lucide-react";
import { useState, type SyntheticEvent } from "react";

import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const STEPS = [1, 2, 3, 4] as const;

function storageKey(professorId: string): string {
  return `daris.guide.session.v1:${professorId}`;
}

function storedOpen(professorId: string | undefined): boolean | null {
  if (!professorId || typeof window === "undefined") return null;
  try {
    const value = window.localStorage.getItem(storageKey(professorId));
    return value === "open" ? true : value === "closed" ? false : null;
  } catch {
    return null;
  }
}

/**
 * How a lecture runs, from the code on the screen to the seminar task. Closed, it is one row:
 * the lecturer's way back to this help. It opens on its own only until the lecturer has run a
 * lecture to the end, and it remembers a lecturer closing or reopening it.
 */
export function SessionGuide({
  professorId,
  defaultOpen,
  className,
}: {
  professorId?: string;
  defaultOpen: boolean;
  className?: string;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(() => storedOpen(professorId) ?? defaultOpen);

  function toggle(event: SyntheticEvent<HTMLDetailsElement>) {
    const next = event.currentTarget.open;
    // The browser also fires "toggle" when the page first renders it open; that is not a choice.
    if (next === open) return;
    setOpen(next);
    if (!professorId) return;
    try {
      window.localStorage.setItem(storageKey(professorId), next ? "open" : "closed");
    } catch {
      // A browser that refuses storage simply asks again next time.
    }
  }

  return (
    <details open={open} onToggle={toggle} className={cn("group border-y border-border", className)}>
      <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2.5 font-semibold [&::-webkit-details-marker]:hidden">
        <CircleHelp aria-hidden className="size-5 shrink-0 text-primary" />
        {t("guide.title")}
        <ChevronDown aria-hidden className="ml-auto size-4 shrink-0 text-muted transition-transform duration-200 group-open:rotate-180 motion-reduce:transition-none" />
      </summary>
      <p className="max-w-2xl text-sm leading-6 text-muted">{t("guide.lede")}</p>
      <ol className="grid gap-x-8 gap-y-5 pb-6 pt-5 sm:grid-cols-2 xl:grid-cols-4">
        {STEPS.map((step) => (
          <li key={step} className="flex min-w-0 gap-3">
            <span aria-hidden className="grid size-7 shrink-0 place-items-center rounded-full bg-primary-soft text-sm font-semibold tabular-nums text-primary-strong">
              {step}
            </span>
            <div className="min-w-0">
              <h3 className="font-semibold leading-7">{t(`guide.step${step}.title`)}</h3>
              <p className="mt-1 text-sm leading-6 text-muted">{t(`guide.step${step}.body`)}</p>
            </div>
          </li>
        ))}
      </ol>
    </details>
  );
}
