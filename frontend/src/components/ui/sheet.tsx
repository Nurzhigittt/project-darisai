"use client";

import { X } from "lucide-react";
import { useEffect, useId, useRef, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

type SheetProps = {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  /**
   * "auto" rises from the bottom on phones, where the thumb is, and docks to the right from
   * the small breakpoint up. "right" and "bottom" pin one placement at every width.
   */
  side?: "auto" | "right" | "bottom";
};

const placement = {
  right: "ml-auto h-dvh max-h-none w-[min(92vw,440px)] rounded-l-3xl border-l",
  bottom: "mt-auto h-fit max-h-[85dvh] w-full max-w-none rounded-t-3xl border-t",
  auto: cn(
    "mt-auto h-fit max-h-[85dvh] w-full max-w-none rounded-t-3xl border-t",
    "sm:ml-auto sm:mt-0 sm:h-dvh sm:max-h-none sm:w-[min(92vw,440px)] sm:rounded-l-3xl sm:rounded-t-none sm:border-l sm:border-t-0",
  ),
} as const;

export function Sheet({ open, onClose, title, children, side = "auto" }: SheetProps) {
  const { t } = useI18n();
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  const rises = side !== "right";

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      data-side={side}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      className={cn(
        "m-0 flex-col border-border bg-surface p-0 text-foreground shadow-soft open:flex",
        "backdrop:bg-[var(--scrim)]",
        placement[side],
      )}
    >
      <div className="flex items-center justify-between gap-4 border-b border-border px-6 py-4">
        <h2 id={titleId} className="text-lg font-semibold">
          {title}
        </h2>
        <IconButton label={t("common.close")} onClick={onClose}>
          <X aria-hidden className="size-5" />
        </IconButton>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-6">{children}</div>
      {rises ? (
        // On a phone the header close sits out of thumb reach once the sheet is tall; repeat it at the bottom.
        <div className={cn("border-t border-border px-6 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]", side === "auto" && "sm:hidden")}>
          <Button variant="secondary" className="w-full" onClick={onClose}>
            {t("common.close")}
          </Button>
        </div>
      ) : null}
    </dialog>
  );
}
