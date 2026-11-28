import type { ReactNode } from "react";
import { Database, Layers, RotateCcw, Shield, Users } from "lucide-react";
import type { DataSourceMode } from "../../types/admin";

export type AdminSection = "asset-types" | "users" | "roles";

interface AdminLayoutProps {
  activeSection: AdminSection;
  onSelectSection: (section: AdminSection) => void;
  counts: {
    assetTypes: number;
    users: number;
    roles: number;
  };
  modes: {
    assetTypes: DataSourceMode;
    users: DataSourceMode;
    roles: DataSourceMode;
  };
  onResetSandbox: () => void;
  children: ReactNode;
}

export function AdminLayout({
  activeSection,
  onSelectSection,
  counts,
  modes,
  onResetSandbox,
  children,
}: AdminLayoutProps) {
  const navItems: Array<{
    id: AdminSection;
    label: string;
    description: string;
    count: number;
    icon: typeof Layers;
  }> = [
    {
      id: "asset-types",
      label: "Asset Types",
      description: "Schemas, colors & geometry",
      count: counts.assetTypes,
      icon: Layers,
    },
    {
      id: "users",
      label: "Users",
      description: "Accounts & role assignment",
      count: counts.users,
      icon: Users,
    },
    {
      id: "roles",
      label: "Roles & Permissions",
      description: "Access profiles & capabilities",
      count: counts.roles,
      icon: Shield,
    },
  ];

  const allLive =
    modes.assetTypes === "live" &&
    modes.users === "live" &&
    modes.roles === "live";

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
      <div className="grid gap-6 lg:grid-cols-[260px_1fr]">
        <aside className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-2 shadow-sm">
            <div className="px-3 py-2 text-xs font-semibold tracking-wider text-slate-400 uppercase">
              Admin Menu
            </div>
            <nav aria-label="Admin sections" className="space-y-1">
              {navItems.map((item) => {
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
                        <div className="text-sm font-medium">{item.label}</div>
                        <div
                          className={`text-xs ${
                            isActive ? "text-slate-300" : "text-slate-500"
                          }`}
                        >
                          {item.description}
                        </div>
                      </div>
                    </div>
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                        isActive
                          ? "bg-white/15 text-white"
                          : "bg-slate-100 text-slate-700"
                      }`}
                    >
                      {item.count}
                    </span>
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
              <Database className="h-4 w-4 text-slate-500" />
              Data Persistence Mode
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
              {allLive
                ? "Connected live to FastAPI + Neon PostgreSQL for Asset Types, Users, and Roles."
                : `Asset Types (${modes.assetTypes}), Users (${modes.users}), Roles (${modes.roles}). Sandbox items automatically switch to live once 04_users_roles.sql is run and Render deploys.`}
            </p>
            <button
              type="button"
              onClick={onResetSandbox}
              className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reload from Live API / Reset
            </button>
          </div>
        </aside>

        <main className="min-w-0">{children}</main>
      </div>
    </div>
  );
}
