import { cn } from "@/lib/utils";

const SIZES = {
  /** Panels beside the live room and in the invitation. */
  md: {
    row: "gap-1.5",
    tile: "h-12 w-[34px] rounded-[10px] border-border bg-background text-[26px]",
  },
  /** The screen for the hall, read from the back row. */
  xl: {
    row: "gap-[clamp(6px,0.8vw,12px)] max-[700px]:justify-center",
    tile: "h-[clamp(3.35rem,7.3vw,7rem)] w-[clamp(2.75rem,6vw,5.75rem)] rounded-[18px] border-foreground/[0.28] bg-foreground/[0.08] text-[clamp(2rem,4.7vw,4.5rem)] max-[700px]:h-[15.8vw] max-[700px]:w-[13vw]",
  },
} as const;

/**
 * A join code as it reads on a board: one soft-cornered tile per character. Screen readers, and a
 * selection that is copied, get the plain code. A zero carries a dot, so it cannot be read as O.
 */
export function CodeTiles({
  code,
  size = "md",
  className,
}: {
  code: string;
  size?: keyof typeof SIZES;
  className?: string;
}) {
  return (
    <span data-testid="join-code" className={cn("flex", SIZES[size].row, className)}>
      <span className="sr-only">{code}</span>
      {Array.from(code).map((char, index) => (
        <span
          key={index}
          aria-hidden
          className={cn("grid select-none place-items-center border font-display font-bold leading-none tabular-nums text-foreground", SIZES[size].tile)}
        >
          {char === "0" ? <span className="join-code-zero">0</span> : char}
        </span>
      ))}
    </span>
  );
}
