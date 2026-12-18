"use client";

import { Check, Copy, ExternalLink, History, Link2Off, Pencil, Send, X } from "lucide-react";
import { useState, type KeyboardEvent } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Kbd } from "@/components/ui/kbd";
import type { HandoffLink, Insight } from "@/lib/api/client";
import { copyText } from "@/lib/clipboard";
import { useI18n } from "@/lib/i18n";
import { formatDate } from "@/lib/format-date";

import { insightActions, safeHandoffUrl } from "./insight-actions";
import { InsightContentView } from "./insight-content";
import styles from "./brief.module.css";

export function InsightCard({ insight, link, disabled, busy, onApprove, onEdit, onReject, onPublish, onHistory, onRevoke, revoked = false }: {
  insight: Insight;
  link?: HandoffLink;
  disabled: boolean;
  busy: string | null;
  onApprove: () => void;
  onEdit: () => void;
  onReject: () => void;
  onPublish: () => void;
  onHistory: () => void;
  onRevoke: () => void;
  revoked?: boolean;
}) {
  const { t, locale } = useI18n();
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const actions = insightActions(insight);
  const url = !revoked && link && insight.status === "published" ? safeHandoffUrl(link.handoff_url) : null;

  async function copy() {
    if (!url) return;
    const ok = await copyText(url);
    setCopied(ok);
    setCopyFailed(!ok);
  }

  // Keys act on the card that holds focus, by physical key so they work in every layout.
  // A, E and R only do what the buttons do: R opens the reject dialog, nothing is decided in bulk.
  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.defaultPrevented || event.repeat || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    const target = event.target;
    if (target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
    if (document.querySelector("dialog[open]")) return;
    const step = event.code === "KeyJ" || event.code === "ArrowDown" ? 1 : event.code === "KeyK" || event.code === "ArrowUp" ? -1 : 0;
    if (step) {
      const cards = Array.from(document.querySelectorAll<HTMLElement>("[data-insight-card]"));
      const next = cards[cards.indexOf(event.currentTarget) + step];
      if (next) {
        event.preventDefault();
        next.focus();
      }
      return;
    }
    if (disabled) return;
    const action = event.code === "KeyA" && actions.approve ? onApprove
      : event.code === "KeyE" && actions.edit ? onEdit
        : event.code === "KeyR" && actions.reject ? onReject : null;
    if (!action) return;
    event.preventDefault();
    action();
  }

  const actionButtons = <>
    {actions.approve ? <Button disabled={disabled} loading={busy === "approve"} onClick={onApprove} aria-keyshortcuts="A">
      <Check aria-hidden className="size-4" />{t("insight.approve")}<Kbd>A</Kbd>
    </Button> : null}
    {actions.edit ? <Button variant="secondary" disabled={disabled} onClick={onEdit} aria-keyshortcuts="E">
      <Pencil aria-hidden className="size-4" />{t("insight.edit")}<Kbd>E</Kbd>
    </Button> : null}
    {actions.reject ? <Button variant="ghost" disabled={disabled} onClick={onReject} aria-keyshortcuts="R">
      <X aria-hidden className="size-4" />{t("insight.reject")}<Kbd>R</Kbd>
    </Button> : null}
    {actions.publish ? <Button variant={insight.status === "published" ? "secondary" : "primary"} disabled={disabled} loading={busy === "publish"} onClick={onPublish}>
      <Send aria-hidden className="size-4" />{t(insight.status === "published" ? "brief.createLink" : "insight.publish")}
    </Button> : null}
    <Button variant="ghost" disabled={disabled} onClick={onHistory}>
      <History aria-hidden className="size-4" />{t("brief.decisionHistory")}
    </Button>
    {insight.kind === "handoff" && insight.status === "published" && Boolean(link) && !revoked ? <Button variant="secondary" disabled={disabled} onClick={onRevoke}>
      <Link2Off aria-hidden className="size-4" />{t("brief.revokeLink")}
    </Button> : null}
  </>;

  return <article data-testid={`insight-${insight.insight_id}`} data-insight-card tabIndex={0} aria-label={insight.content.headline}
    aria-keyshortcuts="J K A E R" onKeyDown={onKeyDown} className="rounded-[20px] focus-visible:outline-offset-4">
    <Card className="overflow-hidden p-5 sm:p-8 lg:p-10">
      <div className="mb-7 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <Badge>{t(`insight.status.${insight.status}`)}</Badge>
          <Badge tone="primary">
            {insight.source === "live" && insight.generator_model
              ? t("insight.source.liveModel", { model: insight.generator_model })
              : t(`insight.source.${insight.source}`)}
          </Badge>
          {revoked ? <Badge tone="danger">{t("insight.linkRevoked")}</Badge> : null}
        </div>
        <time dateTime={insight.created_at} className="text-xs font-medium text-muted">
          {formatDate(insight.created_at, locale, { year: true })}
        </time>
      </div>
      <InsightContentView content={insight.content} />
      {insight.decision_reason ? <div className="mt-5 rounded-xl bg-neutral-soft/60 px-4 py-3">
        <p className="text-sm font-semibold">{t("insight.reason")}</p>
        <p className="mt-1 whitespace-pre-wrap break-words text-muted">{insight.decision_reason}</p>
      </div> : null}
      {url && link ? <div className="app-panel app-panel-mint mt-6 space-y-4 p-5 sm:p-6">
        <Input label={t("brief.link")} readOnly value={url} onFocus={(event) => event.target.select()} />
        <p className="text-sm text-muted">{t("brief.linkExpires", { date: formatDate(link.expires_at, locale, { year: true, time: true }) })}</p>
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={() => void copy()}><Copy aria-hidden className="size-4" />{t(copied ? "common.linkCopied" : "insight.copy")}</Button>
          <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-2 rounded-xl px-3 font-semibold underline">
            {t("insight.view")}<ExternalLink aria-hidden className="size-4" />
          </a>
        </div>
        <p role="status" className="text-sm">{copyFailed ? t("brief.copyFailed") : copied ? t("common.linkCopied") : ""}</p>
      </div> : null}
      {/* With a live link the one job left is sharing it: Copy leads, the rest folds away. */}
      {insight.status !== "rejected" && url ? <details className={styles.more}>
        <summary>{t("insight.moreActions")}</summary>
        <div className={styles.actions}>{actionButtons}</div>
      </details> : insight.status !== "rejected" ? <div className={styles.actions}>{actionButtons}</div> : null}
      {revoked ? <p role="status" className="app-panel app-panel-rose mt-5 p-5 text-sm leading-6">{t("brief.revoked")}</p> : null}
      {insight.kind === "handoff" && insight.status === "published" ? <p className="mt-4 text-sm text-muted">{t("brief.extraLinkNotice")}</p> : null}
    </Card>
  </article>;
}
