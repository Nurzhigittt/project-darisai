import { cn } from "@/lib/utils";

/**
 * A join code as students copy it from the board. None of the brand faces has a
 * slashed zero, so each 0 gets a centred dot here: it cannot be read as the letter O.
 * The text content, and the rendered text a selection copies, stay the plain code.
 * Callers set letter-spacing through --join-tracking so the dot stays centred.
 */
export function JoinCode({ code, className }: { code: string; className?: string }) {
  return (
    <span className={cn("tabular-nums", className)}>
      {Array.from(code).map((char, index) =>
        char === "0" ? (
          <span key={index} className="join-code-zero">0</span>
        ) : (
          char
        ),
      )}
    </span>
  );
}
