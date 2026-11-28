import {
  Activity,
  Map as MapIcon,
  MapPin,
  RefreshCw,
  Settings2,
} from "lucide-react";
import type { ApiHealthState } from "../types/admin";

export type TopView = "admin" | "map";

interface AppHeaderProps {
  activeView: TopView;
  onChangeView: (view: TopView) => void;
  health: ApiHealthState;
  onRetryHealth: () => void;
}

export function AppHeader({
  activeView,
  onChangeView,
  health,
  onRetryHealth,
}: AppHeaderProps) {
  const statusStyles = {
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
      label: "API Offline (Sandbox)",
    },
  }[health.status];

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-900 text-white shadow-sm">
            <MapPin className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-base font-semibold tracking-tight text-slate-900">
              Roanoke GIS Asset Manager
            </h1>
            <p className="text-xs text-slate-500">
              PostGIS + FastAPI Administration &amp; Spatial Console
            </p>
          </div>
        </div>

        <nav
          aria-label="Primary navigation"
          className="flex items-center rounded-lg border border-slate-200 bg-slate-100 p-1"
        >
          <button
            type="button"
            onClick={() => onChangeView("admin")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition ${
              activeView === "admin"
                ? "bg-white text-slate-900 shadow-sm"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Settings2 className="h-4 w-4" />
            Admin Console
          </button>
          <button
            type="button"
            onClick={() => onChangeView("map")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition ${
              activeView === "map"
                ? "bg-white text-slate-900 shadow-sm"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <MapIcon className="h-4 w-4" />
            Map View
          </button>
        </nav>

        <button
          type="button"
          onClick={onRetryHealth}
          title={
            health.error
              ? `${health.error} — Click to retry /health`
              : "Click to re-check Render /health"
          }
          className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium transition hover:opacity-90 ${statusStyles.badge}`}
        >
          <span className={`h-2 w-2 rounded-full ${statusStyles.dot}`} />
          <span>{statusStyles.label}</span>
          {health.status === "checking" ? (
            <Activity className="h-3.5 w-3.5" />
          ) : (
            <RefreshCw className="h-3.5 w-3.5 opacity-75" />
          )}
        </button>
      </div>
    </header>
  );
}
