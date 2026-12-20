"use client";

import Image from "next/image";
import Link from "next/link";

import { useSignedIn } from "@/lib/hooks/use-signed-in";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/** One brand file per theme: the theme is an attribute, so both are in the markup. */
function Art({ name, width, height, className }: { name: "logo" | "mark"; width: number; height: number; className: string }) {
  return (
    <>
      <Image src={`/brand/${name}.svg`} alt="" width={width} height={height} loading="eager" className={cn(className, "dark:hidden")} />
      <Image src={`/brand/${name}-dark.svg`} alt="" width={width} height={height} loading="eager" className={cn(className, "hidden dark:block")} />
    </>
  );
}

export function Logo({
  href,
  compact = false,
  className,
}: {
  /** Left out, it leads home: a signed-in lecturer's lectures, otherwise the start page. null draws no link. */
  href?: string | null;
  /**
   * true shows the symbol alone on phones, where the header also holds the sections;
   * "narrow" does so only on the narrowest phones, where the bar would otherwise overflow.
   */
  compact?: boolean | "narrow";
  className?: string;
}) {
  const { t } = useI18n();
  const signedIn = useSignedIn();
  const target = href === undefined ? (signedIn ? "/lectures" : "/") : href;
  const art = (
    <span className="inline-flex items-center">
      {compact ? (
        <span className={compact === true ? "sm:hidden" : "min-[360px]:hidden"}>
          <Art name="mark" width={28} height={28} className="size-7" />
        </span>
      ) : null}
      <span className={cn(compact === true && "hidden sm:inline", compact === "narrow" && "max-[359px]:hidden")}>
        <Art name="logo" width={121} height={28} className="h-[26px] w-auto sm:h-7" />
      </span>
      <span className="sr-only">DärisAI</span>
    </span>
  );
  if (!target) return <span className={className}>{art}</span>;
  return (
    <Link href={target} className={cn("inline-flex min-h-11 shrink-0 items-center rounded-lg", className)} aria-label={t("nav.home")}>
      {art}
    </Link>
  );
}
