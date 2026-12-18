"use client";

import { Check, Copy, Expand, Link2 } from "lucide-react";
import Link from "next/link";
import { QRCodeSVG } from "qrcode.react";
import { useEffect, useRef, useState } from "react";

import { buttonClasses } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { copyText } from "@/lib/clipboard";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/**
 * The invitation before a lecture starts: a QR code, the code in tiles as it reads on a board,
 * a copy button exactly as wide as the code, the link, and the way to the projector view.
 */
export function JoinInvitePanel({
  code,
  url,
  title,
  presentHref,
  className,
}: {
  code: string;
  url: string;
  title: string;
  presentHref: string;
  className?: string;
}) {
  const { t } = useI18n();
  const { push } = useToast();
  const [copied, setCopied] = useState<"code" | "link" | null>(null);
  const resetTimer = useRef<number | null>(null);

  useEffect(() => () => {
    if (resetTimer.current !== null) window.clearTimeout(resetTimer.current);
  }, []);

  async function copy(kind: "code" | "link", text: string) {
    if (await copyText(text)) {
      setCopied(kind);
      push({ title: t(kind === "link" ? "common.linkCopied" : "common.codeCopied"), tone: "success" });
      if (resetTimer.current !== null) window.clearTimeout(resetTimer.current);
      resetTimer.current = window.setTimeout(() => setCopied(null), 2_000);
    } else {
      push({ title: t("common.copyFailed"), description: text, tone: "info" });
    }
  }

  const shownUrl = url.replace(/^https?:\/\//, "");

  return (
    <div className={cn("app-panel p-5 sm:p-6", className)}>
      <h2 id="join-title" className="text-xl font-semibold">{t("prof.live.joinTitle")}</h2>
      <p className="mt-1 text-sm leading-6 text-muted">{t("prof.live.joinBody")}</p>

      <div className="mt-5 flex flex-wrap items-center gap-5">
        <div className="shrink-0 rounded-2xl border border-black/5 bg-white p-2.5 shadow-[0_12px_28px_-18px_#122c3440]">
          <QRCodeSVG
            value={url}
            size={128}
            level="M"
            bgColor="#FFFFFF"
            fgColor="#122C34"
            marginSize={1}
            aria-label={t("prof.live.qrLabel", { title })}
            role="img"
          />
        </div>
        {/* An inline grid: the copy button below takes the code's own width, no more. */}
        <div className="inline-grid min-w-0 gap-2">
          <span className="text-sm font-medium text-muted">{t("prof.live.code")}</span>
          <span data-testid="join-code" className="flex gap-1.5">
            <span className="sr-only">{code}</span>
            {Array.from(code).map((char, index) => (
              <span
                key={index}
                aria-hidden
                className="grid h-12 w-[34px] place-items-center rounded-[10px] border border-border bg-background font-display text-[26px] font-bold tabular-nums text-foreground"
              >
                {char === "0" ? <span className="join-code-zero">0</span> : char}
              </span>
            ))}
          </span>
          <button
            type="button"
            onClick={() => void copy("code", code)}
            className={cn(buttonClasses({ variant: "secondary", size: "sm" }), "w-full justify-center")}
          >
            {copied === "code" ? <Check aria-hidden className="size-4" /> : <Copy aria-hidden className="size-4" />}
            {copied === "code" ? t("common.codeCopied") : t("common.copyCode")}
          </button>
        </div>
      </div>

      <div className="mt-4 flex min-h-11 items-center gap-2 rounded-xl border border-border bg-background/60 py-1 pl-3 pr-1">
        <Link2 aria-hidden className="size-4 shrink-0 text-muted" />
        <span className="min-w-0 flex-1 truncate text-sm" title={url}>{shownUrl}</span>
        <button
          type="button"
          onClick={() => void copy("link", url)}
          className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-sm font-semibold text-primary hover:bg-primary-soft"
        >
          {copied === "link" ? <Check aria-hidden className="size-4" /> : <Copy aria-hidden className="size-4" />}
          {copied === "link" ? t("common.linkCopied") : t("common.copyLink")}
        </button>
      </div>

      <Link href={presentHref} className={cn(buttonClasses({ size: "lg" }), "mt-4 w-full")}>
        <Expand aria-hidden className="size-4" />
        {t("live.showOnScreen")}
      </Link>
    </div>
  );
}
