import { Users } from "lucide-react";

import { cn } from "@/lib/utils";

/** A group's name on a lecture. A group is only a label: no members, no identities. */
export function GroupChip({ label, className }: { label: string; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-good-soft px-2.5 py-0.5 text-[13px] font-semibold text-good-ink",
        className,
      )}
    >
      <Users aria-hidden className="size-3.5" />
      {label}
    </span>
  );
}

/** "A", "A and B", "A, B and C" in the reader's language. */
export function listLabels(labels: string[], and: (rest: string, last: string) => string): string {
  if (labels.length <= 1) return labels[0] ?? "";
  return and(labels.slice(0, -1).join(", "), labels.at(-1) ?? "");
}
