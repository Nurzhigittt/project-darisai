"use client";

import { ChevronDown } from "lucide-react";
import { useId, type SelectHTMLAttributes } from "react";

import { cn } from "@/lib/utils";

export type SelectProps = SelectHTMLAttributes<HTMLSelectElement> & {
  label: string;
  hideLabel?: boolean;
};

/**
 * A native select with the same label, frame and 48 px height as Input, so the two sit on one
 * line in a form row: label baselines match, and so do the box edges.
 */
export function Select({ id, label, hideLabel, className, children, ...props }: SelectProps) {
  const generatedId = useId();
  const selectId = id ?? generatedId;
  return (
    <div className="space-y-2">
      <label
        htmlFor={selectId}
        className={cn("block text-sm font-semibold text-foreground", hideLabel && "sr-only")}
      >
        {label}
      </label>
      <div className="relative flex h-12 items-center rounded-xl border border-control bg-surface transition-colors focus-within:border-primary focus-within:ring-1 focus-within:ring-primary">
        <select
          id={selectId}
          className={cn(
            "h-full w-full min-w-0 cursor-pointer appearance-none rounded-xl bg-transparent pl-4 pr-10 text-base text-foreground outline-none",
            className,
          )}
          {...props}
        >
          {children}
        </select>
        <ChevronDown aria-hidden className="pointer-events-none absolute right-3.5 size-4 text-muted" />
      </div>
    </div>
  );
}
