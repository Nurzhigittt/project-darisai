"use client";

import Link from "next/link";
import { Fragment } from "react";

import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export type Crumb = { label: string; href?: string };

/** The path above a page title; replaces the separate «Назад» links of each screen. */
export function Breadcrumbs({ items, className }: { items: Crumb[]; className?: string }) {
  const { t } = useI18n();
  return (
    <nav aria-label={t("shell.breadcrumb")} className={cn("text-sm text-muted", className)}>
      <ol className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {items.map((item, index) => {
          const last = index === items.length - 1;
          return (
            <Fragment key={`${item.label}-${index}`}>
              <li className="min-w-0 break-words">
                {item.href && !last ? (
                  <Link href={item.href} className="underline-offset-4 hover:text-foreground hover:underline">
                    {item.label}
                  </Link>
                ) : (
                  <span aria-current={last ? "page" : undefined} className={cn(last && "text-foreground")}>
                    {item.label}
                  </span>
                )}
              </li>
              {!last ? (
                <li aria-hidden className="select-none">
                  /
                </li>
              ) : null}
            </Fragment>
          );
        })}
      </ol>
    </nav>
  );
}
