import type { CSSProperties } from "react";

import { cn } from "@/lib/utils";

import styles from "./op-art.module.css";

/**
 * Decorative op-art rings that spread from one point (`center`, from the top of the layer).
 * `page`: berry and mint rings on an open page, fading out at the top and bottom.
 * `berry`: light rings on the berry panel. The caller places the layer.
 */
export function OpArt({
  tone = "page",
  center,
  className,
}: {
  tone?: "page" | "berry";
  center?: string;
  className?: string;
}) {
  return (
    <div
      aria-hidden
      data-testid="op-art"
      className={cn(styles.layer, tone === "page" ? styles.edges : styles.onBerry, className)}
      style={center ? ({ "--op-cy": center } as CSSProperties) : undefined}
    >
      <i className={styles.first} />
      {tone === "page" ? <i className={styles.second} /> : null}
    </div>
  );
}
