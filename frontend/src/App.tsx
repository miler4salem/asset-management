import { useCallback, useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, X } from "lucide-react";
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
  resetAdminSandbox,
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
import { MapView } from "./components/map/MapView";
import { AdminLayout, type AdminSection } from "./components/admin/AdminLayout";
import { AssetTypesPanel } from "./components/admin/AssetTypesPanel";
import { RolesPanel } from "./components/admin/RolesPanel";
import { UsersPanel } from "./components/admin/UsersPanel";
import type {
  ApiHealthState,
  AssetType,
  AssetTypeInput,
  AuthUser,
  DataSourceMode,
  LoginResponse,
  Role,
  RoleInput,
  User,
  UserInput,
} from "./types/admin";

interface ToastMessage {
  id: number;
  kind: "success" | "error";
  text: string;
}

function hasAnyAdminPermission(user: AuthUser): boolean {
  return (
    user.permissions.includes("asset_types:manage") ||
    user.permissions.includes("users:manage") ||
    user.permissions.includes("roles:manage")
  );
}

export function App() {
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [checkingSession, setCheckingSession] = useState<boolean>(() =>
    Boolean(getAuthToken()),
  );

  const [activeView, setActiveView] = useState<TopView>("admin");
  const [activeSection, setActiveSection] =
    useState<AdminSection>("asset-types");

  const [health, setHealth] = useState<ApiHealthState>({ status: "checking" });
  const [loadingData, setLoadingData] = useState(false);
  const [openingApiDocs, setOpeningApiDocs] = useState(false);

  const [assetTypes, setAssetTypes] = useState<AssetType[]>([]);
  const [assetTypesMode, setAssetTypesMode] = useState<DataSourceMode>("live");
  const [roles, setRoles] = useState<Role[]>([]);
  const [rolesMode, setRolesMode] = useState<DataSourceMode>("live");
  const [users, setUsers] = useState<User[]>([]);
  const [usersMode, setUsersMode] = useState<DataSourceMode>("live");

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
        const [typesResult, rolesResult, usersResult] = await Promise.all([
          fetchAssetTypes(),
          canReadRoles
            ? fetchRoles()
            : Promise.resolve({ items: [] as Role[], mode: "live" as const }),
          canManageUsers
            ? fetchUsers()
            : Promise.resolve({ items: [] as User[], mode: "live" as const }),
        ]);
        setAssetTypes(typesResult.items);
        setAssetTypesMode(typesResult.mode);
        setRoles(rolesResult.items);
        setRolesMode(rolesResult.mode);
        setUsers(usersResult.items);
        setUsersMode(usersResult.mode);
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
      setActiveView(hasAnyAdminPermission(user) ? "admin" : "map");
      setActiveSection("asset-types");
      await loadPermittedData(user);
    },
    [loadPermittedData],
  );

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
    const { item, mode } = await createAssetType(input);
    setAssetTypes((prev) =>
      [...prev, item].sort((a, b) => a.label.localeCompare(b.label)),
    );
    setAssetTypesMode(mode);
    notify(
      "success",
      `Created asset type "${item.label}"${mode === "sandbox" ? " (local sandbox)" : ""}.`,
    );
  };

  const handleUpdateAssetType = async (id: string, input: AssetTypeInput) => {
    const { item, mode } = await updateAssetType(id, input);
    setAssetTypes((prev) =>
      prev
        .map((existing) => (existing.id === id ? item : existing))
        .sort((a, b) => a.label.localeCompare(b.label)),
    );
    setAssetTypesMode(mode);
    notify(
      "success",
      `Updated asset type "${item.label}"${mode === "sandbox" ? " (local sandbox)" : ""}.`,
    );
  };

  const handleDeleteAssetType = async (id: string) => {
    try {
      const { mode } = await deleteAssetType(id);
      setAssetTypes((prev) => prev.filter((item) => item.id !== id));
      setAssetTypesMode(mode);
      notify("success", "Asset type deleted.");
    } catch (error) {
      notify(
        "error",
        error instanceof Error ? error.message : "Could not delete asset type.",
      );
    }
  };

  const handleCreateUser = async (input: UserInput) => {
    const { item, mode } = await createUser(input);
    setUsers((prev) =>
      [...prev, item].sort((a, b) => a.full_name.localeCompare(b.full_name)),
    );
    setUsersMode(mode);
    notify(
      "success",
      `Created user "${item.full_name}"${mode === "sandbox" ? " (local sandbox)" : ""}.`,
    );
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
    const { item, mode } = await updateUser(id, input);
    setUsers((prev) => prev.map((u) => (u.id === id ? item : u)));
    setUsersMode(mode);
    if (authUser && id === authUser.id) {
      await refreshCurrentUserProfile();
    }
    notify(
      "success",
      `Updated user "${item.full_name}"${mode === "sandbox" ? " (local sandbox)" : ""}.`,
    );
  };

  const handleAssignRoles = async (userId: string, roleIds: string[]) => {
    const { item, mode } = await assignUserRoles(userId, roleIds);
    setUsers((prev) => prev.map((u) => (u.id === userId ? item : u)));
    setUsersMode(mode);
    if (authUser && userId === authUser.id) {
      await refreshCurrentUserProfile();
    }
    notify(
      "success",
      `Updated roles for "${item.full_name}"${mode === "sandbox" ? " (local sandbox)" : ""}.`,
    );
  };

  const handleDeleteUser = async (id: string) => {
    try {
      const { mode } = await deleteUser(id);
      setUsers((prev) => prev.filter((u) => u.id !== id));
      setUsersMode(mode);
      notify("success", "User removed.");
    } catch (error) {
      notify(
        "error",
        error instanceof Error ? error.message : "Could not delete user.",
      );
    }
  };

  const handleCreateRole = async (input: RoleInput) => {
    const { item, mode } = await createRole(input);
    setRoles((prev) => [...prev, item]);
    setRolesMode(mode);
    notify(
      "success",
      `Created role "${item.name}"${mode === "sandbox" ? " (local sandbox)" : ""}.`,
    );
  };

  const handleUpdateRole = async (id: string, input: RoleInput) => {
    const { item, mode } = await updateRole(id, input);
    setRoles((prev) => prev.map((r) => (r.id === id ? item : r)));
    setRolesMode(mode);
    if (authUser && authUser.role_ids.includes(id)) {
      await refreshCurrentUserProfile();
    }
    notify(
      "success",
      `Updated role "${item.name}"${mode === "sandbox" ? " (local sandbox)" : ""}.`,
    );
  };

  const handleDeleteRole = async (id: string) => {
    try {
      const { mode } = await deleteRole(id);
      setRoles((prev) => prev.filter((r) => r.id !== id));
      setRolesMode(mode);
      notify("success", "Role deleted.");
    } catch (error) {
      notify(
        "error",
        error instanceof Error ? error.message : "Could not delete role.",
      );
    }
  };

  const handleResetSandbox = async () => {
    if (!authUser) return;
    if (
      !window.confirm(
        "Clear local browser cache and reload permitted data from the live API?",
      )
    ) {
      return;
    }

    const canManageUsers = authUser.permissions.includes("users:manage");
    const canReadRoles =
      authUser.permissions.includes("roles:manage") || canManageUsers;

    if (canManageUsers && canReadRoles) {
      const fresh = await resetAdminSandbox();
      setAssetTypes(fresh.assetTypes);
      setAssetTypesMode(fresh.assetTypesMode);
      setRoles(fresh.roles);
      setRolesMode(fresh.rolesMode);
      setUsers(fresh.users);
      setUsersMode(fresh.usersMode);
    } else {
      window.localStorage.clear();
      await loadPermittedData(authUser);
    }
    notify("success", "Reloaded admin data from API / reset local cache.");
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
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <div className="rounded-xl border border-slate-200 bg-white px-6 py-4 text-sm text-slate-600 shadow-sm">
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
        />
        {toast && (
          <div className="fixed right-5 bottom-5 z-50 flex max-w-sm items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm shadow-lg">
            {toast.kind === "success" ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
            )}
            <span className="text-slate-800">{toast.text}</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="ml-1 rounded p-0.5 text-slate-400 hover:text-slate-600"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}
      </>
    );
  }

  const canManageAssetTypes =
    authUser.permissions.includes("asset_types:manage");
  const canManageUsers = authUser.permissions.includes("users:manage");
  const canManageRoles = authUser.permissions.includes("roles:manage");
  const isSystemAdmin = authUser.roles.some((role) => role.code === "ADMIN");

  const handleRefreshAssetTypes = async () => {
    const res = await fetchAssetTypes();
    setAssetTypes(res.items);
    setAssetTypesMode(res.mode);
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <AppHeader
        activeView={activeView}
        onChangeView={setActiveView}
        health={health}
        onRetryHealth={() => void runHealthCheck()}
        currentUser={authUser}
        onSignOut={handleSignOut}
      />

      {activeView === "map" ? (
        <MapView
          assetTypes={assetTypes}
          currentUser={authUser}
          onNotify={notify}
          onRefreshAssetTypes={handleRefreshAssetTypes}
        />
      ) : (
        <AdminLayout
          activeSection={activeSection}
          onSelectSection={setActiveSection}
          counts={{
            assetTypes: assetTypes.length,
            users: users.length,
            roles: roles.length,
          }}
          modes={{
            assetTypes: assetTypesMode,
            users: usersMode,
            roles: rolesMode,
          }}
          permissions={{
            canManageAssetTypes,
            canManageUsers,
            canManageRoles,
          }}
          isSystemAdmin={isSystemAdmin}
          openingApiDocs={openingApiDocs}
          onOpenApiDocs={() => void handleOpenApiDocs()}
          onResetSandbox={() => void handleResetSandbox()}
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

          {activeSection === "users" && canManageUsers && (
            <UsersPanel
              users={users}
              roles={roles}
              loading={loadingData}
              currentUserId={authUser.id}
              canManageUsers={canManageUsers}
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

      {toast && (
        <div className="fixed right-5 bottom-5 z-50 flex max-w-sm items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm shadow-lg">
          {toast.kind === "success" ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
          )}
          <span className="text-slate-800">{toast.text}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="ml-1 rounded p-0.5 text-slate-400 hover:text-slate-600"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  );
}
