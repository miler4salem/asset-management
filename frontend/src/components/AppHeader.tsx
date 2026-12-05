import {
  ClipboardList,
  FileCheck2,
  LogOut,
  Map as MapIcon,
  MapPin,
  Moon,
  Settings2,
  Sun,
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
  theme: "dark" | "light";
  onToggleTheme: () => void;
}

const NAV_ITEMS: Array<{
  id: TopView;
  label: string;
  icon: typeof Settings2;
}> = [
  { id: "admin", label: "Admin", icon: Settings2 },
  { id: "office", label: "Office", icon: ClipboardList },
  { id: "permits", label: "Permits", icon: FileCheck2 },
  { id: "map", label: "Map", icon: MapIcon },
];

export function AppHeader({
  activeView,
  onChangeView,
  health,
  onRetryHealth,
  currentUser,
  onSignOut,
  theme,
  onToggleTheme,
}: AppHeaderProps) {
  const primaryRoleLabel =
    currentUser.roles.length > 0
      ? currentUser.roles.map((r) => r.name).join(", ")
      : "No Role";

  return (
    <header className="sticky top-0 z-30 border-b border-[var(--ui-border)] bg-[var(--ui-surface)]">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-md bg-[var(--ui-accent)] text-white">
            <MapPin className="h-4 w-4" />
          </div>
          <h1 className="text-sm font-semibold tracking-tight text-[var(--ui-ink)] sm:text-base">
            Roanoke GIS
          </h1>
        </div>

        <nav aria-label="Primary navigation" className="flex items-center gap-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onChangeView(item.id)}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition ${
                  active
                    ? "bg-[var(--ui-accent-soft)] text-[var(--ui-accent-text)]"
                    : "text-[var(--ui-ink-secondary)] hover:bg-[var(--ui-surface-hover)] hover:text-[var(--ui-ink)]"
                }`}
              >
                <Icon className="h-4 w-4" />
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-2">
          <ApiHealthPill health={health} onRetry={onRetryHealth} compact />

          <button
            type="button"
            onClick={onToggleTheme}
            title={
              theme === "dark" ? "Switch to light mode" : "Switch to dark mode"
            }
            aria-label={
              theme === "dark" ? "Switch to light mode" : "Switch to dark mode"
            }
            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[var(--ui-ink-secondary)] transition hover:bg-[var(--ui-surface-hover)] hover:text-[var(--ui-ink)]"
          >
            {theme === "dark" ? (
              <Sun className="h-4 w-4" />
            ) : (
              <Moon className="h-4 w-4" />
            )}
          </button>

          <div className="hidden h-4 w-px bg-[var(--ui-border-strong)] sm:block" />

          <div className="hidden text-right leading-tight sm:block">
            <div className="text-xs font-semibold text-[var(--ui-ink)]">
              {currentUser.full_name}
            </div>
            <div className="text-[11px] text-[var(--ui-ink-muted)]">
              {primaryRoleLabel}
            </div>
          </div>

          <button
            type="button"
            onClick={onSignOut}
            title="Sign out"
            className="inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium text-[var(--ui-ink-secondary)] transition hover:bg-[var(--ui-surface-hover)] hover:text-[var(--ui-ink)]"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Sign Out</span>
          </button>
        </div>
      </div>
    </header>
  );
}
