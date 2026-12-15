"use client";

import { Clock3, NotebookPen } from "lucide-react";

import type { InsightContent, TranscriptCitation } from "@/lib/api/client";
import { useI18n } from "@/lib/i18n";
import { formatOffset } from "@/lib/utils";

import styles from "./brief.module.css";

function CitationList({ citations }: { citations?: TranscriptCitation[] }) {
  const { t } = useI18n();
  if (!citations?.length) return null;
  // An inline disclosure, not a box: the quotes open in place under what they support.
  return <details className={styles.evidence}>
    <summary>{t("insight.evidence")}</summary>
    <ol className="mt-3 space-y-4">
      {citations.map((citation, index) => <li key={`${citation.segment_id}:${index}`}>
        <figure className="border-l-2 border-primary/40 pl-4">
          <blockquote className="whitespace-pre-wrap text-sm leading-6">{citation.quote}</blockquote>
          <figcaption className="mt-2 text-xs font-medium leading-5 tabular-nums text-muted">{t("insight.evidenceTime", { start: formatOffset(citation.start_ms), end: formatOffset(citation.end_ms) })}</figcaption>
        </figure>
      </li>)}
    </ol>
  </details>;
}

/**
 * One material as plain, divided sections inside its card: the moments in a ruled list,
 * then the seminar task. Nothing here is a card of its own.
 * `student` wording avoids lecturer-side terms such as "signal window" on the public Handoff page.
 */
export function InsightContentView({ content, audience = "lecturer" }: { content: InsightContent; audience?: "lecturer" | "student" }) {
  const { t } = useI18n();
  return (
    <div className={styles.content}>
      <h2 className="max-w-4xl text-2xl font-bold leading-tight tracking-tight sm:text-3xl">{content.headline}</h2>
      <p className="mt-2 flex items-center gap-1.5 text-sm text-muted">
        <Clock3 aria-hidden className="size-4 shrink-0" />
        {t("insight.readTime", { seconds: content.read_time_sec })}
      </p>
      {(content.concepts?.length ?? 0) > 0 ? (
        <section className="mt-6">
          {/* Named for assistive tech only: the concept titles below already read as the section. */}
          <h3 className="sr-only">{t("insight.concepts")}</h3>
          <ul className={styles.concepts}>
            {content.concepts?.map((concept, index) => {
              const windowed = typeof concept.window_start_ms === "number" && typeof concept.window_end_ms === "number";
              const counted = typeof concept.unique_signals === "number";
              return (
                <li key={index} className={styles.concept}>
                  <h4>{concept.title}</h4>
                  {windowed || counted ? <p className="mt-1 flex flex-wrap gap-x-2 text-xs font-medium leading-6 tabular-nums text-muted">
                    {windowed ? <span>{t(audience === "student" ? "insight.signalWindowStudent" : "insight.signalWindow", { start: formatOffset(concept.window_start_ms!), end: formatOffset(concept.window_end_ms!) })}</span> : null}
                    {windowed && counted ? <span aria-hidden>·</span> : null}
                    {counted ? <span>{t("insight.uniqueSignals", { count: concept.unique_signals! })}</span> : null}
                  </p> : null}
                  <p className="mt-2 max-w-3xl whitespace-pre-wrap leading-7">{concept.detail}</p>
                  <CitationList citations={concept.citations} />
                </li>
              );
            })}
          </ul>
          {content.concepts?.some((concept) => typeof concept.unique_signals === "number") ? <p className="mt-3 max-w-3xl text-xs leading-6 text-muted">{t("insight.signalCaution")}</p> : null}
        </section>
      ) : null}
      {content.task ? (
        <section className={styles.task}>
          <div className="flex flex-wrap items-center justify-between gap-3 text-sm font-semibold text-muted">
            <span className="flex items-center gap-2 text-foreground"><NotebookPen aria-hidden className="size-4 text-primary" />{t("insight.task")}</span>
            {content.task.duration_minutes ? <span>{t("insight.minutes", { minutes: content.task.duration_minutes })}</span> : null}
          </div>
          <h3 className="mt-3 text-xl font-bold leading-snug tracking-tight">{content.task.title}</h3>
          <p className="mt-2 max-w-3xl whitespace-pre-wrap leading-7">{content.task.instructions}</p>
          <CitationList citations={content.task.grounded_in} />
        </section>
      ) : null}
    </div>
  );
}
