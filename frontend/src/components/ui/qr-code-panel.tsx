"use client";

import { Check, Copy, ExternalLink } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { JoinCode } from "@/components/ui/join-code";
import { copyText } from "@/lib/clipboard";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

type Props = {
  value: string;
  code: string;
  title: string;
  className?: string;
  size?: number;
  showInstructions?: boolean;
  presentationHref?: string;
};

export function QRCodePanel({
  value,
  code,
  title,
  className,
  size = 220,
  showInstructions = true,
  presentationHref,
}: Props) {
  const { t } = useI18n();
  const { push } = useToast();
  const [copied, setCopied] = useState<"link" | "code" | null>(null);
  const resetTimer = useRef<number | null>(null);

  useEffect(() => () => {
    if (resetTimer.current !== null) window.clearTimeout(resetTimer.current);
  }, []);

  // The join link and the join code are different things: each has its own
  // handler, button label, success message and manual-copy fallback.
  async function copy(kind: "link" | "code", text: string) {
    if (await copyText(text)) {
      setCopied(kind);
      push({ title: t(kind === "link" ? "common.linkCopied" : "common.codeCopied"), tone: "success" });
      if (resetTimer.current !== null) window.clearTimeout(resetTimer.current);
      resetTimer.current = window.setTimeout(() => setCopied(null), 2_000);
    } else {
      push({ title: t("common.copyFailed"), description: text, tone: "info" });
    }
  }
  const copyLink = () => copy("link", value);
  const copyCode = () => copy("code", code);

  return (
    <div className={cn("flex flex-col items-center text-center", className)}>
      <div className="max-w-full rounded-[20px] border border-black/5 bg-white p-4 shadow-[0_12px_28px_-18px_#122c3440] sm:p-5">
        <QRCodeSVG
          value={value}
          size={size}
          level="M"
          bgColor="#FFFFFF"
          fgColor="#122C34"
          marginSize={2}
          aria-label={t("prof.live.qrLabel", { title })}
          role="img"
          className="h-auto max-w-full"
        />
      </div>
      {/* The label stands above the code on one centred axis; the code gives back its trailing tracking so it centres too. */}
      {/* The label takes the paragraph's colour so a host panel (the berry invitation) can recolour it. */}
      <p className="mt-5 flex flex-col items-center gap-1.5 text-muted">
        <span className="text-sm leading-5">{t("prof.live.code")}</span>
        <span
          data-testid="join-code"
          className="font-display text-[clamp(1.9rem,7vw,2.65rem)] font-semibold leading-none tabular-nums text-foreground [--join-tracking:0.15em] [letter-spacing:var(--join-tracking)] [margin-inline-end:calc(-1*var(--join-tracking))]"
        >
          <JoinCode code={code} />
        </span>
      </p>
      {showInstructions ? (
        <p className="mt-2 max-w-sm text-sm leading-6 text-muted">
          {t("prof.live.joinBody")}
        </p>
      ) : null}
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        <Button variant="secondary" size="sm" onClick={copyLink}>
          {copied === "link" ? (
            <Check aria-hidden className="size-4" />
          ) : (
            <Copy aria-hidden className="size-4" />
          )}
          {copied === "link" ? t("common.linkCopied") : t("common.copyLink")}
        </Button>
        <Button variant="secondary" size="sm" onClick={copyCode}>
          {copied === "code" ? (
            <Check aria-hidden className="size-4" />
          ) : (
            <Copy aria-hidden className="size-4" />
          )}
          {copied === "code" ? t("common.codeCopied") : t("common.copyCode")}
        </Button>
        {presentationHref ? (
          <a
            href={presentationHref}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-semibold text-foreground hover:bg-primary-soft/60"
          >
            <ExternalLink aria-hidden className="size-4" />
            {t("prof.live.present")}
          </a>
        ) : null}
      </div>
    </div>
  );
}
