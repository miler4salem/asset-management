import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Lock, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import {
  PERMISSIONS_CATALOG,
  type PermissionKey,
  type Role,
  type RoleInput,
  type User,
} from "../../types/admin";

interface RolesPanelProps {
  roles: Role[];
  users: User[];
  loading: boolean;
  canManageRoles?: boolean;
  onCreateRole: (input: RoleInput) => Promise<void>;
  onUpdateRole: (id: string, input: RoleInput) => Promise<void>;
  onDeleteRole: (id: string) => Promise<void>;
}

function slugifyRoleCode(text: string): string {
  return text
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

export function RolesPanel({
  roles,
  users,
  loading,
  canManageRoles = true,
  onCreateRole,
  onUpdateRole,
  onDeleteRole,
}: RolesPanelProps) {
  const [search, setSearch] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [editingRole, setEditingRole] = useState<Role | null>(null);

  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [codeManuallyEdited, setCodeManuallyEdited] = useState(false);
  const [description, setDescription] = useState("");
  const [permissions, setPermissions] = useState<PermissionKey[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [busyRoleId, setBusyRoleId] = useState<string | null>(null);

  const userCountByRole = useMemo(() => {
    const counts = new Map<string, number>();
    for (const user of users) {
      for (const roleId of user.role_ids) {
        counts.set(roleId, (counts.get(roleId) ?? 0) + 1);
      }
    }
    return counts;
  }, [users]);

  const permissionLabels = useMemo(
    () => new Map(PERMISSIONS_CATALOG.map((p) => [p.key, p.label])),
    [],
  );

  const filteredRoles = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return roles;
    return roles.filter(
      (role) =>
        role.name.toLowerCase().includes(query) ||
        role.code.toLowerCase().includes(query) ||
        role.description.toLowerCase().includes(query),
    );
  }, [roles, search]);

  useEffect(() => {
    if (!modalOpen) return;
    setError(null);
    if (editingRole) {
      setName(editingRole.name);
      setCode(editingRole.code);
      setCodeManuallyEdited(true);
      setDescription(editingRole.description);
      setPermissions(editingRole.permissions);
    } else {
      setName("");
      setCode("");
      setCodeManuallyEdited(false);
      setDescription("");
      setPermissions(["inspections:create", "data:export"]);
    }
  }, [modalOpen, editingRole]);

  const togglePermission = (key: PermissionKey) => {
    setPermissions((prev) =>
      prev.includes(key) ? prev.filter((p) => p !== key) : [...prev, key],
    );
  };

  const handleSaveRole = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);

    const trimmedName = name.trim();
    const normalizedCode = slugifyRoleCode(code);

    if (!trimmedName) {
      setError("Role name is required.");
      return;
    }
    if (!normalizedCode) {
      setError("Role code is required.");
      return;
    }

    setSubmitting(true);
    try {
      const payload: RoleInput = {
        name: trimmedName,
        code: normalizedCode,
        description: description.trim(),
        permissions,
      };
      if (editingRole) {
        await onUpdateRole(editingRole.id, payload);
      } else {
        await onCreateRole(payload);
      }
      setModalOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save role.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteRole = async (role: Role) => {
    const assignedCount = role.user_count ?? userCountByRole.get(role.id) ?? 0;
    if (role.is_system || assignedCount > 0) return;
    if (!window.confirm(`Delete role "${role.name}" (${role.code})?`)) {
      return;
    }
    setBusyRoleId(role.id);
    try {
      await onDeleteRole(role.id);
    } finally {
      setBusyRoleId(null);
    }
  };

  return (
    <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-6 py-5">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            Roles &amp; Permissions
          </h2>
          <p className="text-sm text-slate-600">
            Define capability profiles such as Supervisor, Inspector, or custom
            team roles.
          </p>
        </div>
        {canManageRoles ? (
          <button
            type="button"
            onClick={() => {
              setEditingRole(null);
              setModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-slate-800"
          >
            <Plus className="h-4 w-4" />
            New Role
          </button>
        ) : (
          <span className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-medium text-slate-600">
            Read-only
          </span>
        )}
      </div>

      <div className="border-b border-slate-100 bg-slate-50/60 px-6 py-3">
        <div className="relative w-full sm:max-w-xs">
          <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search roles..."
            className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pr-3 pl-9 text-sm focus:border-slate-900 focus:outline-none"
          />
        </div>
      </div>

      {loading ? (
        <div className="p-8 text-center text-sm text-slate-500">
          Loading roles...
        </div>
      ) : filteredRoles.length === 0 ? (
        <div className="p-8 text-center text-sm text-slate-500">
          No matching roles found.
        </div>
      ) : (
        <div className="grid gap-4 p-6 md:grid-cols-2">
          {filteredRoles.map((role) => {
            const assignedCount =
              role.user_count ?? userCountByRole.get(role.id) ?? 0;
            const isBusy = busyRoleId === role.id;
            const deleteBlocked = isBusy || role.is_system || assignedCount > 0;
            return (
              <div
                key={role.id}
                className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/50 p-4"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-sm font-semibold text-slate-900">
                          {role.name}
                        </h3>
                        {role.is_system && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                            <Lock className="h-3 w-3" />
                            System
                          </span>
                        )}
                      </div>
                      <div className="font-mono text-xs text-slate-500">
                        {role.code} · {assignedCount} user
                        {assignedCount === 1 ? "" : "s"}
                      </div>
                    </div>

                    {canManageRoles && (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingRole(role);
                            setModalOpen(true);
                          }}
                          disabled={isBusy}
                          title="Edit role"
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-white hover:text-slate-900 disabled:opacity-50"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteRole(role)}
                          disabled={deleteBlocked}
                          title={
                            role.is_system
                              ? "System roles cannot be deleted"
                              : assignedCount > 0
                                ? `Assigned to ${assignedCount} user(s); unassign first`
                                : "Delete role"
                          }
                          className={`rounded-lg p-1.5 ${
                            deleteBlocked
                              ? "cursor-not-allowed text-slate-300"
                              : "text-slate-500 hover:bg-rose-50 hover:text-rose-600"
                          }`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    )}
                  </div>

                  {role.description && (
                    <p className="mt-2 text-xs text-slate-600">
                      {role.description}
                    </p>
                  )}

                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {role.permissions.length === 0 ? (
                      <span className="text-xs text-slate-400">
                        No permissions granted
                      </span>
                    ) : (
                      role.permissions.map((perm) => (
                        <span
                          key={perm}
                          className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700"
                        >
                          {permissionLabels.get(perm) ?? perm}
                        </span>
                      ))
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-xl bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <h3 className="text-lg font-semibold text-slate-900">
                {editingRole ? `Edit "${editingRole.name}"` : "Create Role"}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form
              onSubmit={handleSaveRole}
              className="space-y-4 overflow-y-auto px-6 py-5"
            >
              {error && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
                  {error}
                </div>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Role Name *
                  </label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => {
                      const val = e.target.value;
                      setName(val);
                      if (!editingRole && !codeManuallyEdited) {
                        setCode(slugifyRoleCode(val));
                      }
                    }}
                    placeholder="e.g. Crew Lead"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                    required
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Role Code *
                  </label>
                  <input
                    type="text"
                    value={code}
                    disabled={editingRole?.is_system}
                    onChange={(e) => {
                      setCodeManuallyEdited(true);
                      setCode(e.target.value.toUpperCase());
                    }}
                    placeholder="e.g. CREW_LEAD"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm uppercase focus:border-slate-900 focus:outline-none disabled:bg-slate-100 disabled:text-slate-500"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Description
                </label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="What responsibilities does this role cover?"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">
                  Permissions ({permissions.length} selected)
                </label>
                <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
                  {PERMISSIONS_CATALOG.map((perm) => (
                    <label
                      key={perm.key}
                      className="flex cursor-pointer items-start gap-2.5 text-sm"
                    >
                      <input
                        type="checkbox"
                        checked={permissions.includes(perm.key)}
                        onChange={() => togglePermission(perm.key)}
                        className="mt-0.5 h-4 w-4 rounded border-slate-300"
                      />
                      <div>
                        <div className="font-medium text-slate-900">
                          {perm.label}
                        </div>
                        <div className="text-xs text-slate-500">
                          {perm.description}
                        </div>
                      </div>
                    </label>
                  ))}
                </div>
              </div>

              <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  {submitting
                    ? "Saving..."
                    : editingRole
                      ? "Save Changes"
                      : "Create Role"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
