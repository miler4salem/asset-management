import { ArrowLeft, BookmarkPlus, X } from "lucide-react";

export interface FilterChip {
  key: string;
  label: string;
  onRemove?: () => void;
}

interface FilterChipsBarProps {
  dashboardLabel: string;
  onBackToDashboard: () => void;
  chips: FilterChip[];
  onClearAll?: () => void;
  onSaveSearch?: () => void;
}

export function FilterChipsBar({
  dashboardLabel,
  onBackToDashboard,
  chips,
  onClearAll,
  onSaveSearch,
}: FilterChipsBarProps) {
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--ui-border)] bg-[var(--ui-surface)] px-3.5 py-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onBackToDashboard}
          className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-[var(--ui-accent-text)] transition hover:bg-[var(--ui-surface-hover)]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          {dashboardLabel}
        </button>

        {chips.length > 0 && (
          <div className="h-4 w-px bg-[var(--ui-border-strong)]" />
        )}

        {chips.map((chip) => (
          <span
            key={chip.key}
            className="inline-flex items-center gap-1 rounded-full bg-[var(--ui-accent-soft)] px-2.5 py-0.5 text-xs font-medium text-[var(--ui-accent-text)]"
          >
            <span>{chip.label}</span>
            {chip.onRemove && (
              <button
                type="button"
                onClick={chip.onRemove}
                aria-label={`Remove ${chip.label} filter`}
                className="rounded-full p-0.5 hover:bg-black/15"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </span>
        ))}

        {chips.length > 1 && onClearAll && (
          <button
            type="button"
            onClick={onClearAll}
            className="text-xs text-[var(--ui-ink-muted)] hover:text-[var(--ui-ink)]"
          >
            Clear all
          </button>
        )}
      </div>

      {onSaveSearch && (
        <button
          type="button"
          onClick={onSaveSearch}
          className="ui-btn-secondary px-2.5 py-1 text-xs"
        >
          <BookmarkPlus className="h-3.5 w-3.5" />
          Save Queue
        </button>
      )}
    </div>
  );
}
