import { Suspense, lazy, useCallback, useEffect, useState } from "react";
import {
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
import { fetchCurrentUser } from "./api/auth";
import { openAdminApiDocs } from "./utils/openApiDocs";
import {
  checkApiHealth,
  clearAuthToken,
  getAuthToken,
  setAuthToken,
  setUnauthorizedHandler,
} from "./api/client";
import { AppHeader, type TopView } from "./components/AppHeader";
import { LoginScreen } from "./components/LoginScreen";
import { ToastBanner, type ToastMessage } from "./components/ToastBanner";
import { AdminLayout, type AdminSection } from "./components/admin/AdminLayout";
import { AssetTypesPanel } from "./components/admin/AssetTypesPanel";
import { AuditLogPanel } from "./components/admin/AuditLogPanel";
import { AutomationPanel } from "./components/admin/AutomationPanel";
import { PermitConfigPanel } from "./components/admin/PermitConfigPanel";
import { RolesPanel } from "./components/admin/RolesPanel";
import { UsersPanel } from "./components/admin/UsersPanel";
import type { PermitNavigationTarget } from "./components/permitting/PermitsView";
import type {
  ApiHealthState,
  AssetType,
  AssetTypeInput,
  AuthUser,
  LoginResponse,
  Role,
  RoleInput,
  User,
  UserInput,
} from "./types/admin";
import type {
  MapNavigationTarget,
  OfficeNavigationTarget,
  OfficeSection,
  TemporaryPermitGraphic,
} from "./types/gis";

const MapView = lazy(() =>
  import("./components/map/MapView").then((m) => ({ default: m.MapView })),
);

const OfficeView = lazy(() =>
  import("./components/office/OfficeView").then((m) => ({
    default: m.OfficeView,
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

export function App() {
  const [theme, setTheme] = useState<"dark" | "light">(() => {
    try {
      return window.localStorage.getItem("roanoke_gis_theme_v1") === "light"
        ? "light"
        : "dark";
    } catch {
      return "dark";
    }
  });

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      window.localStorage.setItem("roanoke_gis_theme_v1", theme);
    } catch {
      // Ignore storage quota restrictions
    }
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === "dark" ? "light" : "dark"));
  }, []);

  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [checkingSession, setCheckingSession] = useState<boolean>(() =>
    Boolean(getAuthToken()),
  );

  const [activeView, setActiveView] = useState<TopView>("admin");
  const [activeSection, setActiveSection] =
    useState<AdminSection>("asset-types");
  const [officeTarget, setOfficeTarget] =
    useState<OfficeNavigationTarget | null>(null);
  const [permitTarget, setPermitTarget] =
    useState<PermitNavigationTarget | null>(null);
  const [mapTarget, setMapTarget] = useState<MapNavigationTarget | null>(null);

  const [health, setHealth] = useState<ApiHealthState>({ status: "checking" });
  const [loadingData, setLoadingData] = useState(false);
  const [openingApiDocs, setOpeningApiDocs] = useState(false);

  const [assetTypes, setAssetTypes] = useState<AssetType[]>([]);
  const [roles, setRoles] = useState<Role[]>([]);
  const [users, setUsers] = useState<User[]>([]);

  const [toast, setToast] = useState<ToastMessage | null>(null);

  const notify = useCallback((kind: "success" | "error", text: string) => {
    setToast({ id: Date.now(), kind, text });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const clearSessionState = useCallback(() => {
    clearAuthToken();
    setAuthUser(null);
    setAssetTypes([]);
    setRoles([]);
    setUsers([]);
    setOfficeTarget(null);
    setPermitTarget(null);
    setMapTarget(null);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      clearSessionState();
      notify("error", "Session expired. Please sign in again.");
    });
    return () => setUnauthorizedHandler(null);
  }, [clearSessionState, notify]);

  const runHealthCheck = useCallback(async () => {
    setHealth({ status: "checking" });
    try {
      const res = await checkApiHealth();
      setHealth({
        status: "online",
        databaseConfigured: res.database_configured,
        checkedAt: new Date().toISOString(),
      });
    } catch (error) {
      setHealth({
        status: "offline",
        checkedAt: new Date().toISOString(),
        error: error instanceof Error ? error.message : "Health check failed",
      });
    }
  }, []);

  const loadPermittedData = useCallback(
    async (user: AuthUser) => {
      const canManageUsers = user.permissions.includes("users:manage");
      const canReadRoles =
        user.permissions.includes("roles:manage") || canManageUsers;

      setLoadingData(true);
      try {
        const [typesItems, rolesItems, usersItems] = await Promise.all([
          fetchAssetTypes(),
          canReadRoles ? fetchRoles() : Promise.resolve([] as Role[]),
          canManageUsers ? fetchUsers() : Promise.resolve([] as User[]),
        ]);
        setAssetTypes(typesItems);
        setRoles(rolesItems);
        setUsers(usersItems);
      } catch (error) {
        notify(
          "error",
          error instanceof Error ? error.message : "Could not load workspace data.",
        );
      } finally {
        setLoadingData(false);
      }
    },
    [notify],
  );

  const applyAuthenticatedUser = useCallback(
    async (user: AuthUser) => {
      setAuthUser(user);
      const defaultView: TopView = hasAnyAdminPermission(user)
        ? "admin"
        : user.permissions.includes("permits:manage") ||
            user.permissions.includes("permits:review") ||
            user.permissions.includes("permits:payments")
          ? "permits"
          : user.permissions.includes("inspections:create") ||
              user.permissions.includes("work_orders:manage")
            ? "office"
            : "map";
      setActiveView(defaultView);
      setActiveSection("asset-types");
      await loadPermittedData(user);
    },
    [loadPermittedData],
  );

  const handleOpenInOffice = useCallback(
    (target: {
      section: OfficeSection;
      assetId: string;
      assetLabel: string;
      action?: "log-inspection" | "create-work-order";
    }) => {
      setOfficeTarget((prev) => ({
        section: target.section,
        assetId: target.assetId,
        assetLabel: target.assetLabel,
        action: target.action,
        nonce: (prev?.nonce ?? 0) + 1,
      }));
      setActiveView("office");
    },
    [],
  );

  const handleLocateOnMap = useCallback((assetId: string) => {
    setMapTarget((prev) => ({
      assetId,
      nonce: (prev?.nonce ?? 0) + 1,
    }));
    setActiveView("map");
  }, []);

  const handleLocatePermitOnMap = useCallback(
    (permitGraphic: TemporaryPermitGraphic) => {
      setMapTarget((prev) => ({
        permitGraphic,
        nonce: (prev?.nonce ?? 0) + 1,
      }));
      setActiveView("map");
    },
    [],
  );

  const handleOpenPermitInPermits = useCallback((permitId: string) => {
    setPermitTarget((prev) => ({
      permitId,
      nonce: (prev?.nonce ?? 0) + 1,
    }));
    setActiveView("permits");
  }, []);

  useEffect(() => {
    void runHealthCheck();

    const token = getAuthToken();
    if (!token) {
      setCheckingSession(false);
      return;
    }

    let cancelled = false;
    void (async () => {
      try {
        const me = await fetchCurrentUser();
        if (!cancelled) {
          await applyAuthenticatedUser(me);
        }
      } catch {
        if (!cancelled) {
          clearSessionState();
        }
      } finally {
        if (!cancelled) {
          setCheckingSession(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [runHealthCheck, applyAuthenticatedUser, clearSessionState]);

  const handleLoginSuccess = async (response: LoginResponse) => {
    setAuthToken(response.access_token);
    await applyAuthenticatedUser(response.user);
    notify("success", `Signed in as ${response.user.full_name}.`);
  };

  const handleSignOut = () => {
    clearSessionState();
    notify("success", "Signed out.");
  };

  const handleCreateAssetType = async (input: AssetTypeInput) => {
    const item = await createAssetType(input);
    setAssetTypes((prev) =>
      [...prev, item].sort((a, b) => a.label.localeCompare(b.label)),
    );
    notify("success", `Created asset type "${item.label}".`);
  };

  const handleUpdateAssetType = async (id: string, input: AssetTypeInput) => {
    const item = await updateAssetType(id, input);
    setAssetTypes((prev) =>
      prev
        .map((existing) => (existing.id === id ? item : existing))
        .sort((a, b) => a.label.localeCompare(b.label)),
    );
    notify("success", `Updated asset type "${item.label}".`);
  };

  const handleDeleteAssetType = async (id: string) => {
    try {
      await deleteAssetType(id);
      setAssetTypes((prev) => prev.filter((item) => item.id !== id));
      notify("success", "Asset type deleted.");
    } catch (error) {
      notify(
        "error",
        error instanceof Error ? error.message : "Could not delete asset type.",
      );
    }
  };

  const handleRefreshAssetTypes = useCallback(async () => {
    const items = await fetchAssetTypes();
    setAssetTypes(items);
  }, []);

  const handleCreateUser = async (input: UserInput) => {
    const item = await createUser(input);
    setUsers((prev) =>
      [...prev, item].sort((a, b) => a.full_name.localeCompare(b.full_name)),
    );
    notify("success", `Created user "${item.full_name}".`);
  };

  const refreshCurrentUserProfile = useCallback(async () => {
    try {
      const me = await fetchCurrentUser();
      setAuthUser(me);
    } catch {
      // Non-fatal; 401 is handled by client unauthorizedHandler
    }
  }, []);

  const handleUpdateUser = async (id: string, input: UserInput) => {
    const item = await updateUser(id, input);
    setUsers((prev) => prev.map((u) => (u.id === id ? item : u)));
    if (authUser && id === authUser.id) {
      await refreshCurrentUserProfile();
    }
    notify("success", `Updated user "${item.full_name}".`);
  };

  const handleAssignRoles = async (userId: string, roleIds: string[]) => {
    const item = await assignUserRoles(userId, roleIds);
    setUsers((prev) => prev.map((u) => (u.id === userId ? item : u)));
    if (authUser && userId === authUser.id) {
      await refreshCurrentUserProfile();
    }
    notify("success", `Updated roles for "${item.full_name}".`);
  };

  const handleDeleteUser = async (id: string) => {
    try {
      await deleteUser(id);
      setUsers((prev) => prev.filter((u) => u.id !== id));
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
    setRoles((prev) => [...prev, item]);
    notify("success", `Created role "${item.name}".`);
  };

  const handleUpdateRole = async (id: string, input: RoleInput) => {
    const item = await updateRole(id, input);
    setRoles((prev) => prev.map((r) => (r.id === id ? item : r)));
    if (authUser && authUser.role_ids.includes(id)) {
      await refreshCurrentUserProfile();
    }
    notify("success", `Updated role "${item.name}".`);
  };

  const handleDeleteRole = async (id: string) => {
    try {
      await deleteRole(id);
      setRoles((prev) => prev.filter((r) => r.id !== id));
      notify("success", "Role deleted.");
    } catch (error) {
      notify(
        "error",
        error instanceof Error ? error.message : "Could not delete role.",
      );
    }
  };

  const handleReloadAdminData = async () => {
    if (!authUser) return;
    await loadPermittedData(authUser);
    notify("success", "Reloaded permitted admin data from live API.");
  };

  const handleOpenApiDocs = async () => {
    if (!authUser) return;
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
          onSuccess={(res) => void handleLoginSuccess(res)}
          theme={theme}
          onToggleTheme={toggleTheme}
        />
        <ToastBanner toast={toast} onDismiss={() => setToast(null)} />
      </>
    );
  }

  const canManageAssetTypes =
    authUser.permissions.includes("asset_types:manage");
  const canManagePermitConfig =
    authUser.permissions.includes("permits:config");
  const canViewAuditLogs = authUser.permissions.includes("audit:view");
  const canManageUsers = authUser.permissions.includes("users:manage");
  const canManageRoles = authUser.permissions.includes("roles:manage");
  const isSystemAdmin = authUser.roles.some((role) => role.code === "ADMIN");

  return (
    <div className="min-h-screen bg-[var(--ui-canvas)] text-[var(--ui-ink)]">
      <AppHeader
        activeView={activeView}
        onChangeView={setActiveView}
        health={health}
        onRetryHealth={() => void runHealthCheck()}
        currentUser={authUser}
        onSignOut={handleSignOut}
        theme={theme}
        onToggleTheme={toggleTheme}
      />

      {activeView === "map" ? (
        <Suspense
          fallback={
            <div className="flex h-[calc(100vh-65px)] items-center justify-center text-sm text-[var(--ui-ink-muted)]">
              Loading interactive Roanoke map...
            </div>
          }
        >
          <MapView
            assetTypes={assetTypes}
            currentUser={authUser}
            appTheme={theme}
            focusTarget={mapTarget}
            onOpenInOffice={handleOpenInOffice}
            onOpenPermitInPermits={handleOpenPermitInPermits}
            onNotify={notify}
            onRefreshAssetTypes={handleRefreshAssetTypes}
          />
        </Suspense>
      ) : activeView === "office" ? (
        <Suspense
          fallback={
            <div className="flex h-[calc(100vh-65px)] items-center justify-center text-sm text-slate-500">
              Loading office operations workspace...
            </div>
          }
        >
          <OfficeView
            assetTypes={assetTypes}
            currentUser={authUser}
            navigationTarget={officeTarget}
            onLocateOnMap={handleLocateOnMap}
            onSwitchToMap={() => setActiveView("map")}
            onNotify={notify}
            onRefreshAssetTypes={handleRefreshAssetTypes}
          />
        </Suspense>
      ) : activeView === "permits" ? (
        <Suspense
          fallback={
            <div className="flex h-[calc(100vh-65px)] items-center justify-center text-sm text-slate-500">
              Loading permitting &amp; licensing workspace...
            </div>
          }
        >
          <PermitsView
            currentUser={authUser}
            navigationTarget={permitTarget}
            onLocatePermitOnMap={handleLocatePermitOnMap}
            onLocateAssetOnMap={handleLocateOnMap}
            onNotify={notify}
          />
        </Suspense>
      ) : (
        <AdminLayout
          activeSection={activeSection}
          onSelectSection={setActiveSection}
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
              loading={loadingData}
              currentUserId={authUser.id}
              onCreateUser={handleCreateUser}
              onUpdateUser={handleUpdateUser}
              onAssignRoles={handleAssignRoles}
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
      )}

      <ToastBanner toast={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}
