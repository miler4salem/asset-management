import { useState, type FormEvent } from "react";
import { X } from "lucide-react";
import type {
  SavedSearchEntityType,
  SavedSearchFilterConfig,
  SavedSearchInput,
  SavedSearchModule,
} from "../../types/dashboard";

interface SaveSearchModalProps {
  open: boolean;
  module: SavedSearchModule;
  entityType: SavedSearchEntityType;
  filterConfig: SavedSearchFilterConfig;
  canPublishShared: boolean;
  onClose: () => void;
  onSave: (input: SavedSearchInput) => Promise<void>;
}

export function SaveSearchModal({
  open,
  module,
  entityType,
  filterConfig,
  canPublishShared,
  onClose,
  onSave,
}: SaveSearchModalProps) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [isShared, setIsShared] = useState(false);
  const [showOnDashboard, setShowOnDashboard] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError("Queue name is required.");
      return;
    }
    setSaving(true);
    try {
      await onSave({
        module,
        entity_type: entityType,
        name: name.trim(),
        description: description.trim() || null,
        filter_config: filterConfig,
        is_shared: canPublishShared ? isShared : false,
        show_on_dashboard: showOnDashboard,
      });
      setName("");
      setDescription("");
      setIsShared(false);
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not save search queue.",
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="ui-card w-full max-w-md overflow-hidden shadow-2xl">
        <div className="flex items-center justify-between border-b border-[var(--ui-border)] px-5 py-3.5">
          <h3 className="text-sm font-semibold text-[var(--ui-ink)]">
            Save Filtered Queue
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-[var(--ui-ink-muted)] hover:bg-[var(--ui-surface-hover)] hover:text-[var(--ui-ink)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4 p-5">
          {error && (
            <div className="rounded-md bg-[var(--ui-danger-soft)] px-3 py-2 text-xs text-[var(--ui-danger)]">
              {error}
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--ui-ink-secondary)]">
              Queue Name
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. My Overdue Stormwater Tasks"
              className="ui-input w-full px-3 py-2 text-xs"
              autoFocus
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--ui-ink-secondary)]">
              Description (optional)
            </label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Short summary shown on the dashboard card"
              className="ui-input w-full px-3 py-2 text-xs"
            />
          </div>

          <div className="space-y-2 pt-1 text-xs text-[var(--ui-ink-secondary)]">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={showOnDashboard}
                onChange={(e) => setShowOnDashboard(e.target.checked)}
                className="rounded"
              />
              Pin as KPI card on dashboard
            </label>

            {canPublishShared && (
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={isShared}
                  onChange={(e) => setIsShared(e.target.checked)}
                  className="rounded"
                />
                Share with everyone in this department
              </label>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-[var(--ui-border)] pt-3">
            <button
              type="button"
              onClick={onClose}
              className="ui-btn-secondary px-3 py-1.5 text-xs"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="ui-btn-primary px-3.5 py-1.5 text-xs"
            >
              {saving ? "Saving..." : "Save Queue"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
