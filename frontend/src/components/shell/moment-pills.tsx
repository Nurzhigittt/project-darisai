import { cn } from "@/lib/utils";

/** Rose time pills for moments that may need an explanation, in place of a chart. */
export function MomentPills({
  times,
  label,
  className,
}: {
  times: string[];
  label: string;
  className?: string;
}) {
  if (times.length === 0) return null;
  return (
    <ul aria-label={label} className={cn("flex flex-wrap gap-1.5", className)}>
      {times.map((time, index) => (
        <li key={`${time}-${index}`} className="app-moment-pill">
          {time}
        </li>
      ))}
    </ul>
  );
}
