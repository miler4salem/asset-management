import type { ReactNode } from "react";
import {
  BookOpen,
  CalendarClock,
  Database,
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
      <div className="grid gap-6 lg:grid-cols-[260px_1fr]">
        <aside className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-2 shadow-sm">
            <div className="px-3 py-2 text-xs font-semibold tracking-wider text-slate-400 uppercase">
              Admin Menu
            </div>
            <nav aria-label="Admin sections" className="space-y-1">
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
                      className={`flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-left transition ${
                        isActive
                          ? "bg-slate-900 text-white shadow-sm"
                          : "text-slate-700 hover:bg-slate-100"
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <Icon
                          className={`h-4 w-4 shrink-0 ${
                            isActive ? "text-sky-300" : "text-slate-500"
                          }`}
                        />
                        <div>
                          <div className="flex items-center gap-1.5 text-sm font-medium">
                            <span>{item.label}</span>
                            {item.readOnly && (
                              <Lock
                                className={`h-3 w-3 ${
                                  isActive ? "text-slate-300" : "text-slate-400"
                                }`}
                              />
                            )}
                          </div>
                          <div
                            className={`text-xs ${
                              isActive ? "text-slate-300" : "text-slate-500"
                            }`}
                          >
                            {item.description}
                          </div>
                        </div>
                      </div>
                      {item.count !== undefined && (
                        <span
                          className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                            isActive
                              ? "bg-white/15 text-white"
                              : "bg-slate-100 text-slate-700"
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

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
              <Database className="h-4 w-4 text-slate-500" />
              Data Source
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
              Connected live to FastAPI + Neon PostgreSQL for permitted admin
              resources.
            </p>
            <button
              type="button"
              onClick={onReloadData}
              disabled={reloading}
              className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 disabled:opacity-60"
            >
              <RotateCcw
                className={`h-3.5 w-3.5 ${reloading ? "animate-spin" : ""}`}
              />
              {reloading ? "Reloading..." : "Reload from Live API"}
            </button>
          </div>

          {isSystemAdmin && onOpenApiDocs && (
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                  <BookOpen className="h-4 w-4 text-sky-600" />
                  API Docs
                </div>
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600">
                  System Admin
                </span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                Open interactive Swagger UI pre-authorized with your active
                session token.
              </p>
              <button
                type="button"
                onClick={onOpenApiDocs}
                disabled={openingApiDocs}
                className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-slate-800 disabled:opacity-60"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                {openingApiDocs ? "Opening API Docs..." : "Open API Docs"}
              </button>
            </div>
          )}
        </aside>

        <main className="min-w-0">{children}</main>
      </div>
    </div>
  );
}
