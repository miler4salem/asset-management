import { Suspense, lazy, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Navigate, Route, Routes, useNavigate, useParams } from "react-router-dom";
import {
  assignUserDomains,
  assignUserRoles,
  createAssetType,
  createRole,
  createUser,
  deleteAssetType,
  deleteRole,
  deleteUser,
  fetchAssetTypes,
  fetchRoles,
  fetchUsers,
  updateAssetType,
  updateRole,
  updateUser,
} from "./api/admin";
import { fetchDomains } from "./api/dashboard";
import { AppHeader } from "./components/AppHeader";
import { LoginScreen } from "./components/LoginScreen";
import { ToastBanner } from "./components/ToastBanner";
import { AdminLayout, type AdminSection } from "./components/admin/AdminLayout";
import { AssetTypesPanel } from "./components/admin/AssetTypesPanel";
import { AuditLogPanel } from "./components/admin/AuditLogPanel";
import { AutomationPanel } from "./components/admin/AutomationPanel";
import { PermitConfigPanel } from "./components/admin/PermitConfigPanel";
import { RolesPanel } from "./components/admin/RolesPanel";
import { UsersPanel } from "./components/admin/UsersPanel";
import { useAuthDomain } from "./contexts/AuthDomainContext";
import type {
  AssetTypeInput,
  AuthUser,
  RoleInput,
  UserInput,
} from "./types/admin";
import { openAdminApiDocs } from "./utils/openApiDocs";

const MapView = lazy(() =>
  import("./components/map/MapView").then((m) => ({ default: m.MapView })),
);

const OperationsDashboard = lazy(() =>
  import("./components/operations/OperationsDashboard").then((m) => ({
    default: m.OperationsDashboard,
  })),
);

const OperationsView = lazy(() =>
  import("./components/operations/OperationsView").then((m) => ({
    default: m.OperationsView,
  })),
);

const PermitsDashboard = lazy(() =>
  import("./components/permitting/PermitsDashboard").then((m) => ({
    default: m.PermitsDashboard,
  })),
);

const PermitsView = lazy(() =>
  import("./components/permitting/PermitsView").then((m) => ({
    default: m.PermitsView,
  })),
);

function hasAnyAdminPermission(user: AuthUser): boolean {
  return (
    user.permissions.includes("asset_types:manage") ||
    user.permissions.includes("permits:config") ||
    user.permissions.includes("audit:view") ||
    user.permissions.includes("users:manage") ||
    user.permissions.includes("roles:manage")
  );
}

function getDefaultLandingRoute(
  user: AuthUser,
  activeDomainCode: string | null,
): string {
  const hasPermittingAccess = user.permissions.some((p) =>
    p.startsWith("permits:"),
  );
  const hasOperationsAccess = user.permissions.some(
    (p) =>
      p === "assets:write" ||
      p === "inspections:create" ||
      p === "work_orders:manage",
  );
  if (
    activeDomainCode === "PERMITTING" ||
    (hasPermittingAccess && !hasOperationsAccess)
  ) {
    return "/permits";
  }
  return "/operations";
}

function AdminWorkspace() {
  const {
    authUser,
    activeDomainId,
    notify,
    refreshCurrentUser,
  } = useAuthDomain();
  const { section } = useParams<{ section?: string }>();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [openingApiDocs, setOpeningApiDocs] = useState(false);

  const canManageAssetTypes =
    authUser?.permissions.includes("asset_types:manage") ?? false;
  const canManagePermitConfig =
    authUser?.permissions.includes("permits:config") ?? false;
  const canViewAuditLogs =
    authUser?.permissions.includes("audit:view") ?? false;
  const canManageUsers =
    authUser?.permissions.includes("users:manage") ?? false;
  const canManageRoles =
    authUser?.permissions.includes("roles:manage") ?? false;
  const isSystemAdmin =
    authUser?.roles.some((role) => role.code === "ADMIN") ?? false;

  const allowedSections = useMemo<AdminSection[]>(() => {
    const list: AdminSection[] = [];
    if (canManageAssetTypes) {
      list.push("asset-types", "automation");
    }
    if (canManagePermitConfig) {
      list.push("permitting-config");
    }
    if (canViewAuditLogs) {
      list.push("audit-log");
    }
    if (canManageUsers) {
      list.push("users");
    }
    if (canManageRoles || canManageUsers) {
      list.push("roles");
    }
    return list;
  }, [
    canManageAssetTypes,
    canManagePermitConfig,
    canViewAuditLogs,
    canManageUsers,
    canManageRoles,
  ]);

  const activeSection: AdminSection = useMemo(() => {
    if (section && allowedSections.includes(section as AdminSection)) {
      return section as AdminSection;
    }
    return allowedSections[0] ?? "asset-types";
  }, [section, allowedSections]);

  const assetTypesQuery = useQuery({
    queryKey: ["asset-types", activeDomainId],
    queryFn: fetchAssetTypes,
    enabled: Boolean(authUser) && canManageAssetTypes,
  });

  const rolesQuery = useQuery({
    queryKey: ["roles"],
    queryFn: fetchRoles,
    enabled:
      Boolean(authUser) &&
      (canManageRoles || canManageUsers || canManagePermitConfig),
  });

  const usersQuery = useQuery({
    queryKey: ["users"],
    queryFn: fetchUsers,
    enabled: Boolean(authUser) && canManageUsers,
  });

  const domainsQuery = useQuery({
    queryKey: ["domains"],
    queryFn: fetchDomains,
    enabled: Boolean(authUser) && canManageUsers,
  });

  if (!authUser || !hasAnyAdminPermission(authUser)) {
    return <Navigate to="/operations" replace />;
  }

  const assetTypes = assetTypesQuery.data ?? [];
  const roles = rolesQuery.data ?? [];
  const users = usersQuery.data ?? [];
  const domains = domainsQuery.data ?? [];
  const loadingData =
    assetTypesQuery.isFetching ||
    rolesQuery.isFetching ||
    usersQuery.isFetching ||
    domainsQuery.isFetching;

  const handleReloadAdminData = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["asset-types"] }),
      qc.invalidateQueries({ queryKey: ["roles"] }),
      qc.invalidateQueries({ queryKey: ["users"] }),
      qc.invalidateQueries({ queryKey: ["domains"] }),
    ]);
    notify("success", "Reloaded permitted admin data from live API.");
  };

  const handleOpenApiDocs = async () => {
    setOpeningApiDocs(true);
    try {
      await openAdminApiDocs(authUser);
    } catch (error) {
      notify(
        "error",
        error instanceof Error ? error.message : "Unable to open API Docs.",
      );
    } finally {
      setOpeningApiDocs(false);
    }
  };

  const handleCreateAssetType = async (input: AssetTypeInput) => {
    const item = await createAssetType(input);
    await qc.invalidateQueries({ queryKey: ["asset-types"] });
    notify("success", `Created asset type "${item.label}".`);
  };

  const handleUpdateAssetType = async (id: string, input: AssetTypeInput) => {
    const item = await updateAssetType(id, input);
    await qc.invalidateQueries({ queryKey: ["asset-types"] });
    notify("success", `Updated asset type "${item.label}".`);
  };

  const handleDeleteAssetType = async (id: string) => {
    try {
      await deleteAssetType(id);
      await qc.invalidateQueries({ queryKey: ["asset-types"] });
      notify("success", "Asset type deleted.");
    } catch (error) {
      notify(
        "error",
        error instanceof Error ? error.message : "Could not delete asset type.",
      );
    }
  };

  const handleCreateUser = async (input: UserInput) => {
    const item = await createUser(input);
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["users"] }),
      qc.invalidateQueries({ queryKey: ["users", "lookup"] }),
    ]);
    notify("success", `Created user "${item.full_name}".`);
  };

  const handleUpdateUser = async (id: string, input: UserInput) => {
    const item = await updateUser(id, input);
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["users"] }),
      qc.invalidateQueries({ queryKey: ["users", "lookup"] }),
    ]);
    if (id === authUser.id) {
      await refreshCurrentUser();
    }
    notify("success", `Updated user "${item.full_name}".`);
  };

  const handleAssignRoles = async (userId: string, roleIds: string[]) => {
    const item = await assignUserRoles(userId, roleIds);
    await qc.invalidateQueries({ queryKey: ["users"] });
    if (userId === authUser.id) {
      await refreshCurrentUser();
    }
    notify("success", `Updated roles for "${item.full_name}".`);
  };

  const handleAssignDomains = async (
    userId: string,
    domainIds: string[],
    defaultDomainId: string | null,
  ) => {
    const item = await assignUserDomains(userId, domainIds, defaultDomainId);
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["users"] }),
      qc.invalidateQueries({ queryKey: ["domains"] }),
    ]);
    if (userId === authUser.id) {
      await refreshCurrentUser();
    }
    notify("success", `Updated departments for "${item.full_name}".`);
  };

  const handleDeleteUser = async (id: string) => {
    try {
      await deleteUser(id);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["users"] }),
        qc.invalidateQueries({ queryKey: ["users", "lookup"] }),
      ]);
      notify("success", "User removed.");
    } catch (error) {
      notify(
        "error",
        error instanceof Error ? error.message : "Could not delete user.",
      );
    }
  };

  const handleCreateRole = async (input: RoleInput) => {
    const item = await createRole(input);
    await qc.invalidateQueries({ queryKey: ["roles"] });
    notify("success", `Created role "${item.name}".`);
  };

  const handleUpdateRole = async (id: string, input: RoleInput) => {
    const item = await updateRole(id, input);
    await qc.invalidateQueries({ queryKey: ["roles"] });
    if (authUser.role_ids.includes(id)) {
      await refreshCurrentUser();
    }
    notify("success", `Updated role "${item.name}".`);
  };

  const handleDeleteRole = async (id: string) => {
    try {
      await deleteRole(id);
      await qc.invalidateQueries({ queryKey: ["roles"] });
      notify("success", "Role deleted.");
    } catch (error) {
      notify(
        "error",
        error instanceof Error ? error.message : "Could not delete role.",
      );
    }
  };

  return (
    <AdminLayout
      activeSection={activeSection}
      onSelectSection={(next) => navigate(`/admin/${next}`)}
      counts={{
        assetTypes: assetTypes.length,
        users: users.length,
        roles: roles.length,
      }}
      permissions={{
        canManageAssetTypes,
        canManagePermitConfig,
        canViewAuditLogs,
        canManageUsers,
        canManageRoles,
      }}
      isSystemAdmin={isSystemAdmin}
      openingApiDocs={openingApiDocs}
      onOpenApiDocs={() => void handleOpenApiDocs()}
      reloading={loadingData}
      onReloadData={() => void handleReloadAdminData()}
    >
      {activeSection === "asset-types" && (
        <AssetTypesPanel
          assetTypes={assetTypes}
          loading={loadingData}
          canManageAssetTypes={canManageAssetTypes}
          onCreate={handleCreateAssetType}
          onUpdate={handleUpdateAssetType}
          onDelete={handleDeleteAssetType}
          onNotify={notify}
        />
      )}

      {activeSection === "automation" && (
        <AutomationPanel
          assetTypes={assetTypes}
          canManage={canManageAssetTypes}
          onNotify={notify}
        />
      )}

      {activeSection === "permitting-config" && (
        <PermitConfigPanel
          roles={roles}
          canManage={canManagePermitConfig}
          onNotify={notify}
        />
      )}

      {activeSection === "audit-log" && canViewAuditLogs && (
        <AuditLogPanel onNotify={notify} />
      )}

      {activeSection === "users" && canManageUsers && (
        <UsersPanel
          users={users}
          roles={roles}
          domains={domains}
          loading={loadingData}
          currentUserId={authUser.id}
          onCreateUser={handleCreateUser}
          onUpdateUser={handleUpdateUser}
          onAssignRoles={handleAssignRoles}
          onAssignDomains={handleAssignDomains}
          onDeleteUser={handleDeleteUser}
          onNotify={notify}
        />
      )}

      {activeSection === "roles" && (canManageRoles || canManageUsers) && (
        <RolesPanel
          roles={roles}
          users={users}
          loading={loadingData}
          canManageRoles={canManageRoles}
          onCreateRole={handleCreateRole}
          onUpdateRole={handleUpdateRole}
          onDeleteRole={handleDeleteRole}
        />
      )}
    </AdminLayout>
  );
}

function RouteFallback({ label }: { label: string }) {
  return (
    <div className="flex h-[calc(100vh-65px)] items-center justify-center text-sm text-[var(--ui-ink-muted)]">
      {label}
    </div>
  );
}

export function App() {
  const {
    authUser,
    checkingSession,
    activeDomainId,
    activeDomain,
    health,
    theme,
    toast,
    toggleTheme,
    dismissToast,
    runHealthCheck,
    handleLoginSuccess,
    handleSignOut,
    switchDomain,
  } = useAuthDomain();

  if (checkingSession) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--ui-canvas)] px-4">
        <div className="ui-card px-6 py-4 text-sm text-[var(--ui-ink-secondary)]">
          Restoring authenticated session...
        </div>
      </div>
    );
  }

  if (!authUser) {
    return (
      <>
        <LoginScreen
          health={health}
          onRetryHealth={() => void runHealthCheck()}
          onSuccess={handleLoginSuccess}
          theme={theme}
          onToggleTheme={toggleTheme}
        />
        <ToastBanner toast={toast} onDismiss={dismissToast} />
      </>
    );
  }

  const defaultRoute = getDefaultLandingRoute(
    authUser,
    activeDomain?.code ?? null,
  );

  return (
    <div className="min-h-screen bg-[var(--ui-canvas)] text-[var(--ui-ink)]">
      <AppHeader
        health={health}
        onRetryHealth={() => void runHealthCheck()}
        currentUser={authUser}
        activeDomainId={activeDomainId}
        onSwitchDomain={switchDomain}
        onSignOut={handleSignOut}
        theme={theme}
        onToggleTheme={toggleTheme}
      />

      <Suspense fallback={<RouteFallback label="Loading workspace..." />}>
        <Routes>
          <Route path="/" element={<Navigate to={defaultRoute} replace />} />
          <Route path="/map" element={<MapView />} />
          <Route path="/operations" element={<OperationsDashboard />} />
          <Route path="/operations/list" element={<OperationsView />} />
          <Route path="/permits" element={<PermitsDashboard />} />
          <Route path="/permits/list" element={<PermitsView />} />
          <Route path="/admin" element={<AdminWorkspace />} />
          <Route path="/admin/:section" element={<AdminWorkspace />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>

      <ToastBanner toast={toast} onDismiss={dismissToast} />
    </div>
  );
}
