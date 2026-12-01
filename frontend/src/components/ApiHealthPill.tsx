import { Activity, RefreshCw } from "lucide-react";
import type { ApiHealthState } from "../types/admin";

interface ApiHealthPillProps {
  health: ApiHealthState;
  onRetry: () => void;
  compact?: boolean;
}

const STATUS_STYLES = {
  checking: {
    dot: "bg-amber-400 animate-pulse",
    badge: "border-amber-200 bg-amber-50 text-amber-800",
    label: "Waking API...",
  },
  online: {
    dot: "bg-emerald-500",
    badge: "border-emerald-200 bg-emerald-50 text-emerald-800",
    label: "API Online",
  },
  offline: {
    dot: "bg-rose-500",
    badge: "border-rose-200 bg-rose-50 text-rose-800",
    label: "API Offline",
  },
} as const;

export function ApiHealthPill({
  health,
  onRetry,
  compact = false,
}: ApiHealthPillProps) {
  const styles = STATUS_STYLES[health.status];
  const iconClass = compact ? "h-3 w-3" : "h-3.5 w-3.5";

  return (
    <button
      type="button"
      onClick={onRetry}
      title={
        health.error
          ? `${health.error} — Click to retry /health`
          : "Click to re-check Render /health"
      }
      className={`inline-flex items-center rounded-full border text-xs font-medium transition hover:opacity-90 ${
        compact ? "gap-1.5 px-2.5 py-1" : "gap-2 px-3 py-1.5"
      } ${styles.badge}`}
    >
      <span className={`h-2 w-2 rounded-full ${styles.dot}`} />
      <span>{styles.label}</span>
      {health.status === "checking" ? (
        <Activity className={iconClass} />
      ) : (
        <RefreshCw className={`${iconClass} opacity-75`} />
      )}
    </button>
  );
}
