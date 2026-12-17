import { LoaderCircle } from "lucide-react";
import { forwardRef, type ButtonHTMLAttributes } from "react";

import { cn } from "@/lib/utils";

type Variant = "primary" | "secondary" | "ghost" | "danger" | "quiet";
type Size = "sm" | "md" | "lg" | "xl";

const variants: Record<Variant, string> = {
  primary:
    "app-primary-button bg-primary text-primary-foreground active:scale-[0.98] disabled:bg-neutral-soft disabled:text-muted-strong disabled:opacity-100",
  secondary:
    "border border-control bg-surface text-foreground hover:border-primary/60 hover:bg-primary-soft/60 active:scale-[0.98]",
  ghost: "text-foreground hover:bg-primary-soft/60",
  danger:
    "bg-danger text-danger-foreground hover:bg-danger/90 active:scale-[0.98]",
  quiet: "bg-primary-soft text-foreground hover:bg-primary-soft/80",
};

const sizes: Record<Size, string> = {
  // 44 px on desktop and 52 px for the main action on a phone; one 12 px control radius, 16 for xl.
  sm: "min-h-11 px-3.5 py-2 text-sm rounded-xl gap-2",
  md: "min-h-11 px-5 py-2 text-base rounded-xl gap-2",
  lg: "min-h-[52px] px-6 py-3 text-base rounded-xl gap-2.5",
  xl: "min-h-14 px-7 py-4 text-lg rounded-2xl gap-3",
};

/** The same look for a link that acts as a button (navigation, not a form action). */
export function buttonClasses({
  variant = "primary",
  size = "md",
  className,
}: { variant?: Variant; size?: Size; className?: string } = {}): string {
  return cn(
    "inline-flex select-none items-center justify-center font-medium transition-[color,background-color,border-color,transform] duration-150 ease-out",
    variants[variant],
    sizes[size],
    className,
  );
}

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { className, variant = "primary", size = "md", loading, disabled, children, ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      className={cn(
        "inline-flex select-none items-center justify-center font-medium transition-[color,background-color,border-color,transform] duration-150 ease-out",
        "disabled:cursor-not-allowed disabled:opacity-55",
        variants[variant],
        sizes[size],
        className,
      )}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading ? <LoaderCircle aria-hidden className="size-5 animate-spin" /> : null}
      {children}
    </button>
  );
});
