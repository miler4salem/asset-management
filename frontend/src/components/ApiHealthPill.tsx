import { RefreshCw } from "lucide-react";
import type { ApiHealthState } from "../types/admin";

interface ApiHealthPillProps {
  health: ApiHealthState;
  onRetry: () => void;
  compact?: boolean;
}

const STATUS_META = {
  checking: {
    dot: "bg-[var(--ui-accent)] animate-pulse",
    label: "Waking API...",
  },
  online: {
    dot: "bg-[var(--ui-success)]",
    label: "API Online",
  },
  offline: {
    dot: "bg-[var(--ui-danger)]",
    label: "API Offline",
  },
} as const;

export function ApiHealthPill({
  health,
  onRetry,
  compact = false,
}: ApiHealthPillProps) {
  const meta = STATUS_META[health.status];

  return (
    <button
      type="button"
      onClick={onRetry}
      title={
        health.error
          ? `${health.error} — Click to retry /health`
          : "Click to re-check Render /health"
      }
      className={`inline-flex items-center gap-1.5 rounded-md text-xs font-medium text-[var(--ui-ink-secondary)] transition hover:bg-[var(--ui-surface-hover)] hover:text-[var(--ui-ink)] ${
        compact ? "px-2 py-1" : "px-2.5 py-1.5"
      }`}
    >
      <span className={`h-2 w-2 rounded-full ${meta.dot}`} />
      <span>{meta.label}</span>
      <RefreshCw
        className={`h-3 w-3 opacity-60 ${
          health.status === "checking" ? "animate-spin" : ""
        }`}
      />
    </button>
  );
}
