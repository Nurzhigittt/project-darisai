"use client";

import Image from "next/image";
import Link from "next/link";

import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export function Logo({
  href = "/",
  light = false,
  compact = false,
  className,
}: {
  href?: string | null;
  light?: boolean;
  /**
   * true hides the wordmark on phones, where the header also holds the sections;
   * "narrow" hides it only on the narrowest phones, where the bar would otherwise overflow.
   */
  compact?: boolean | "narrow";
  className?: string;
}) {
  const { t } = useI18n();
  const mark = (
    <span className="inline-flex items-center gap-2.5">
      <Image
        src="/icons/daris-192.png"
        alt=""
        width={36}
        height={36}
        className={cn(
          "size-9 rounded-[10px]",
          light && "ring-1 ring-white/25",
        )}
        priority
      />
      <span
        className={cn(
          "font-display text-xl font-bold tracking-[-0.04em]",
          compact === true && "hidden sm:inline",
          compact === "narrow" && "max-[359px]:hidden",
          light ? "text-white" : "text-foreground",
        )}
      >
        DärisAI
      </span>
    </span>
  );
  if (!href) return <span className={className}>{mark}</span>;
  return (
    <Link href={href} className={cn("inline-flex min-h-11 shrink-0 items-center rounded-lg", className)} aria-label={t("nav.home")}>
      {mark}
    </Link>
  );
}
