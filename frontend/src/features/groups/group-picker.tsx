"use client";

import { Check, Plus } from "lucide-react";
import { useId, useState } from "react";

import { Button } from "@/components/ui/button";
import type { GroupRef } from "@/lib/api/client";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/**
 * Chooses one or more groups for a lecture, with a small inline form to add a new group.
 * Each group is a toggle button, so a keyboard user hears "pressed" the way a checkbox reads.
 */
export function GroupPicker({
  groups,
  selected,
  onChange,
  onCreate,
  disabled = false,
  labelledBy,
  className,
}: {
  groups: GroupRef[];
  selected: string[];
  onChange: (next: string[]) => void;
  /** Creates a group and returns it, or null when it could not be created. */
  onCreate: (label: string) => Promise<GroupRef | null>;
  disabled?: boolean;
  labelledBy?: string;
  className?: string;
}) {
  const { t } = useI18n();
  const inputId = useId();
  const [adding, setAdding] = useState(false);
  const [label, setLabel] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function toggle(id: string) {
    const on = selected.includes(id);
    // The order of the list is kept, so the chips never jump around.
    onChange(on ? selected.filter((item) => item !== id) : groups.map((group) => group.id).filter((item) => item === id || selected.includes(item)));
  }

  async function add(event: { preventDefault: () => void }) {
    event.preventDefault();
    const value = label.split(/\s+/).filter(Boolean).join(" ");
    if (!value) {
      setError(t("groups.labelRequired"));
      return;
    }
    setSaving(true);
    const created = await onCreate(value);
    setSaving(false);
    if (!created) return;
    if (!selected.includes(created.id)) onChange([...selected, created.id]);
    setLabel("");
    setAdding(false);
  }

  return (
    <div className={className}>
      <div role="group" aria-labelledby={labelledBy} className="flex flex-wrap gap-2">
        {groups.map((group) => {
          const on = selected.includes(group.id);
          return (
            <button
              key={group.id}
              type="button"
              aria-pressed={on}
              disabled={disabled}
              onClick={() => toggle(group.id)}
              className={cn(
                "inline-flex min-h-11 items-center gap-2 rounded-xl border px-4 font-display text-[15px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60",
                on
                  ? "border-primary bg-primary-soft text-primary-strong shadow-[inset_0_0_0_1px_rgb(var(--primary-rgb))]"
                  : "border-border bg-surface text-foreground hover:border-primary",
              )}
            >
              {on ? <Check aria-hidden className="size-4" strokeWidth={2.5} /> : null}
              {group.label}
            </button>
          );
        })}
        {!adding ? (
          <button
            type="button"
            disabled={disabled}
            onClick={() => setAdding(true)}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-dashed border-primary/50 px-4 font-display text-[15px] font-medium text-primary hover:bg-primary-soft/50 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Plus aria-hidden className="size-4" />
            {t("groups.new")}
          </button>
        ) : null}
      </div>
      {adding ? (
        // Not a nested <form>: the picker sits inside the new-lecture form, so Enter is handled here.
        <div className="mt-3 flex flex-wrap items-start gap-2">
          <div className="min-w-0 flex-1">
            <label htmlFor={inputId} className="sr-only">{t("groups.newLabel")}</label>
            <input
              id={inputId}
              autoFocus
              value={label}
              maxLength={40}
              placeholder={t("groups.example")}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? `${inputId}-error` : undefined}
              onChange={(event) => {
                setLabel(event.target.value);
                setError(null);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") void add(event);
                if (event.key === "Escape") {
                  event.stopPropagation();
                  setAdding(false);
                }
              }}
              className="min-h-11 w-full rounded-xl border border-control bg-surface px-3.5 text-[15px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            />
            {error ? <p id={`${inputId}-error`} className="mt-1 text-sm text-danger">{error}</p> : null}
          </div>
          <Button type="button" onClick={(event) => void add(event)} loading={saving}>
            {saving ? t("groups.adding") : t("groups.add")}
          </Button>
          <Button type="button" variant="ghost" onClick={() => setAdding(false)}>
            {t("groups.cancelAdd")}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
