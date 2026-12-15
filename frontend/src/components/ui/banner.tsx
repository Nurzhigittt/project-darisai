import { AlertTriangle, Info, WifiOff } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

type Tone = "info" | "warning" | "offline";

const tones: Record<Tone, string> = {
  info: "border-primary/25 bg-primary-soft/55 text-foreground",
  warning:
    "border-ripple-attention/50 bg-ripple-attention/15 text-foreground",
  // A lost connection is information about the network, not an error the reader made.
  offline: "border-signal/40 bg-signal/10 text-foreground [&>svg]:text-signal",
};

const icons = {
  info: Info,
  warning: AlertTriangle,
  offline: WifiOff,
};

export function Banner({
  tone = "info",
  children,
  className,
}: {
  tone?: Tone;
  children: ReactNode;
  className?: string;
}) {
  const Icon = icons[tone];
  return (
    <div
      role={tone === "info" ? "status" : "alert"}
      className={cn(
        "flex items-start gap-3 rounded-2xl border px-4 py-3 text-sm leading-6",
        tones[tone],
        className,
      )}
    >
      <Icon aria-hidden className="mt-0.5 size-5 shrink-0" />
      <div>{children}</div>
    </div>
  );
}
