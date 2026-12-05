import type { ReactNode } from "react";
import {
  BookOpen,
  CalendarClock,
  ExternalLink,
  FileCog,
  History,
  Layers,
  Lock,
  RotateCcw,
  Shield,
  Users,
} from "lucide-react";

export type AdminSection =
  | "asset-types"
  | "automation"
  | "permitting-config"
  | "audit-log"
  | "users"
  | "roles";

interface AdminLayoutProps {
  activeSection: AdminSection;
  onSelectSection: (section: AdminSection) => void;
  counts: {
    assetTypes: number;
    users: number;
    roles: number;
  };
  permissions: {
    canManageAssetTypes: boolean;
    canManagePermitConfig: boolean;
    canViewAuditLogs: boolean;
    canManageUsers: boolean;
    canManageRoles: boolean;
  };
  isSystemAdmin: boolean;
  openingApiDocs?: boolean;
  onOpenApiDocs?: () => void;
  reloading?: boolean;
  onReloadData: () => void;
  children: ReactNode;
}

export function AdminLayout({
  activeSection,
  onSelectSection,
  counts,
  permissions,
  isSystemAdmin,
  openingApiDocs = false,
  onOpenApiDocs,
  reloading = false,
  onReloadData,
  children,
}: AdminLayoutProps) {
  const canViewRoles = permissions.canManageRoles || permissions.canManageUsers;

  const navItems: Array<{
    id: AdminSection;
    label: string;
    description: string;
    count?: number;
    icon: typeof Layers;
    visible: boolean;
    readOnly: boolean;
  }> = [
    {
      id: "asset-types",
      label: "Asset Types",
      description: "Schemas, colors & geometry",
      count: counts.assetTypes,
      icon: Layers,
      visible: true,
      readOnly: !permissions.canManageAssetTypes,
    },
    {
      id: "automation",
      label: "Automation",
      description: "Schedules & result codes",
      icon: CalendarClock,
      visible: true,
      readOnly: !permissions.canManageAssetTypes,
    },
    {
      id: "permitting-config",
      label: "Permitting Config",
      description: "Types, workflows & fees",
      icon: FileCog,
      visible: true,
      readOnly: !permissions.canManagePermitConfig,
    },
    {
      id: "audit-log",
      label: "Audit Log",
      description: "Cross-module change history",
      icon: History,
      visible: permissions.canViewAuditLogs,
      readOnly: true,
    },
    {
      id: "users",
      label: "Users",
      description: "Accounts & role assignment",
      count: counts.users,
      icon: Users,
      visible: permissions.canManageUsers,
      readOnly: false,
    },
    {
      id: "roles",
      label: "Roles & Permissions",
      description: "Access profiles & capabilities",
      count: counts.roles,
      icon: Shield,
      visible: canViewRoles,
      readOnly: !permissions.canManageRoles,
    },
  ];

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
      <div className="grid gap-6 lg:grid-cols-[256px_1fr]">
        <aside>
          <div className="ui-card overflow-hidden">
            <div className="p-2">
              <div className="px-3 py-2 text-[11px] font-semibold tracking-wider text-[var(--ui-ink-muted)] uppercase">
                Admin Menu
              </div>
              <nav aria-label="Admin sections" className="space-y-0.5">
                {navItems
                  .filter((item) => item.visible)
                  .map((item) => {
                    const Icon = item.icon;
                    const isActive = activeSection === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => onSelectSection(item.id)}
                        className={`flex w-full items-center justify-between rounded-md px-3 py-2 text-left transition ${
                          isActive
                            ? "bg-[var(--ui-accent)] text-white"
                            : "text-[var(--ui-ink-secondary)] hover:bg-[var(--ui-surface-hover)] hover:text-[var(--ui-ink)]"
                        }`}
                      >
                        <div className="flex items-center gap-2.5">
                          <Icon
                            className={`h-4 w-4 shrink-0 ${
                              isActive
                                ? "text-white"
                                : "text-[var(--ui-ink-muted)]"
                            }`}
                          />
                          <div>
                            <div className="flex items-center gap-1.5 text-sm font-medium">
                              <span>{item.label}</span>
                              {item.readOnly && (
                                <Lock
                                  className={`h-3 w-3 ${
                                    isActive
                                      ? "text-white/80"
                                      : "text-[var(--ui-ink-muted)]"
                                  }`}
                                />
                              )}
                            </div>
                            <div
                              className={`text-xs ${
                                isActive
                                  ? "text-white/80"
                                  : "text-[var(--ui-ink-muted)]"
                              }`}
                            >
                              {item.description}
                            </div>
                          </div>
                        </div>
                        {item.count !== undefined && (
                          <span
                            className={`rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums ${
                              isActive
                                ? "bg-white/20 text-white"
                                : "bg-[var(--ui-surface-sunken)] text-[var(--ui-ink-secondary)]"
                            }`}
                          >
                            {item.count}
                          </span>
                        )}
                      </button>
                    );
                  })}
              </nav>
            </div>

            <div className="space-y-2 border-t border-[var(--ui-border)] p-3">
              <button
                type="button"
                onClick={onReloadData}
                disabled={reloading}
                className="ui-btn-secondary w-full px-3 py-1.5 text-xs"
              >
                <RotateCcw
                  className={`h-3.5 w-3.5 ${reloading ? "animate-spin" : ""}`}
                />
                {reloading ? "Reloading..." : "Reload from Live API"}
              </button>

              {isSystemAdmin && onOpenApiDocs && (
                <button
                  type="button"
                  onClick={onOpenApiDocs}
                  disabled={openingApiDocs}
                  className="ui-btn-primary w-full px-3 py-1.5 text-xs"
                >
                  <BookOpen className="h-3.5 w-3.5" />
                  {openingApiDocs ? "Opening API Docs..." : "Open API Docs"}
                  <ExternalLink className="h-3 w-3 opacity-80" />
                </button>
              )}
            </div>
          </div>
        </aside>

        <main className="min-w-0">{children}</main>
      </div>
    </div>
  );
}
