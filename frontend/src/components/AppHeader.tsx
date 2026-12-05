import {
  ClipboardList,
  FileCheck2,
  LogOut,
  Map as MapIcon,
  MapPin,
  Settings2,
} from "lucide-react";
import type { ApiHealthState, AuthUser } from "../types/admin";
import { ApiHealthPill } from "./ApiHealthPill";

export type TopView = "admin" | "office" | "permits" | "map";

interface AppHeaderProps {
  activeView: TopView;
  onChangeView: (view: TopView) => void;
  health: ApiHealthState;
  onRetryHealth: () => void;
  currentUser: AuthUser;
  onSignOut: () => void;
}

export function AppHeader({
  activeView,
  onChangeView,
  health,
  onRetryHealth,
  currentUser,
  onSignOut,
}: AppHeaderProps) {
  const primaryRoleLabel =
    currentUser.roles.length > 0
      ? currentUser.roles.map((r) => r.name).join(", ")
      : "No Role";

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
            onClick={() => onChangeView("office")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition ${
              activeView === "office"
                ? "bg-white text-slate-900 shadow-sm"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <ClipboardList className="h-4 w-4" />
            Office View
          </button>
          <button
            type="button"
            onClick={() => onChangeView("permits")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition ${
              activeView === "permits"
                ? "bg-white text-slate-900 shadow-sm"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <FileCheck2 className="h-4 w-4" />
            Permits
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

        <div className="flex flex-wrap items-center gap-2">
          <ApiHealthPill health={health} onRetry={onRetryHealth} />

          <div className="flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50 py-1 pr-1.5 pl-3">
            <div className="text-right leading-tight">
              <div className="text-xs font-semibold text-slate-800">
                {currentUser.full_name}
              </div>
              <div className="text-[10px] font-medium text-sky-700">
                {primaryRoleLabel}
              </div>
            </div>
            <button
              type="button"
              onClick={onSignOut}
              title="Sign out"
              className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:bg-slate-100 hover:text-slate-900"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </div>
      </div>
    </header>
  );
}
