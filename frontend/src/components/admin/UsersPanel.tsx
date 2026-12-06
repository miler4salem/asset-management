import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  Building2,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserX,
  X,
} from "lucide-react";
import type { Role, User, UserInput } from "../../types/admin";
import type { Domain } from "../../types/dashboard";

interface UsersPanelProps {
  users: User[];
  roles: Role[];
  domains: Domain[];
  loading: boolean;
  currentUserId: string;
  onCreateUser: (input: UserInput) => Promise<void>;
  onUpdateUser: (id: string, input: UserInput) => Promise<void>;
  onAssignRoles: (userId: string, roleIds: string[]) => Promise<void>;
  onAssignDomains: (
    userId: string,
    domainIds: string[],
    defaultDomainId: string | null,
  ) => Promise<void>;
  onDeleteUser: (id: string) => Promise<void>;
  onNotify: (kind: "success" | "error", text: string) => void;
}

export function UsersPanel({
  users,
  roles,
  domains,
  loading,
  currentUserId,
  onCreateUser,
  onUpdateUser,
  onAssignRoles,
  onAssignDomains,
  onDeleteUser,
  onNotify,
}: UsersPanelProps) {
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<string>("all");

  const [userModalOpen, setUserModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [selectedRoleIds, setSelectedRoleIds] = useState<string[]>([]);
  const [selectedDomainIds, setSelectedDomainIds] = useState<string[]>([]);
  const [defaultDomainId, setDefaultDomainId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [assignModalUser, setAssignModalUser] = useState<User | null>(null);
  const [assignRoleIds, setAssignRoleIds] = useState<string[]>([]);
  const [assignError, setAssignError] = useState<string | null>(null);
  const [domainModalUser, setDomainModalUser] = useState<User | null>(null);
  const [modalDomainIds, setModalDomainIds] = useState<string[]>([]);
  const [modalDefaultDomainId, setModalDefaultDomainId] = useState<
    string | null
  >(null);
  const [domainError, setDomainError] = useState<string | null>(null);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);

  const roleMap = useMemo(
    () => new Map(roles.map((role) => [role.id, role])),
    [roles],
  );
  const domainMap = useMemo(
    () => new Map(domains.map((d) => [d.id, d])),
    [domains],
  );

  const filteredUsers = useMemo(() => {
    const query = search.trim().toLowerCase();
    return users.filter((user) => {
      if (roleFilter !== "all" && !user.role_ids.includes(roleFilter)) {
        return false;
      }
      if (!query) return true;
      return (
        user.full_name.toLowerCase().includes(query) ||
        user.email.toLowerCase().includes(query)
      );
    });
  }, [users, search, roleFilter]);

  useEffect(() => {
    if (!userModalOpen) {
      setPassword("");
      return;
    }
    setFormError(null);
    setPassword("");
    if (editingUser) {
      setFullName(editingUser.full_name);
      setEmail(editingUser.email);
      setIsActive(editingUser.is_active);
      setSelectedRoleIds(editingUser.role_ids);
      const editingDomains = editingUser.domains ?? [];
      const userDomainIds = editingDomains.map((d) => d.id);
      const userDefault =
        editingUser.default_domain_id ??
        editingDomains.find((d) => d.is_default)?.id ??
        userDomainIds[0] ??
        null;
      setSelectedDomainIds(userDomainIds);
      setDefaultDomainId(userDefault);
    } else {
      setFullName("");
      setEmail("");
      setIsActive(true);
      setSelectedRoleIds(roles[0] ? [roles[0].id] : []);
      const firstDomainId = domains[0]?.id ?? null;
      setSelectedDomainIds(firstDomainId ? [firstDomainId] : []);
      setDefaultDomainId(firstDomainId);
    }
  }, [userModalOpen, editingUser, roles, domains]);

  const toggleRoleSelection = (
    roleId: string,
    setter: React.Dispatch<React.SetStateAction<string[]>>,
  ) => {
    setter((prev) =>
      prev.includes(roleId)
        ? prev.filter((id) => id !== roleId)
        : [...prev, roleId],
    );
  };

  const toggleDomainSelection = (
    domainId: string,
    idsSetter: React.Dispatch<React.SetStateAction<string[]>>,
    defaultValue: string | null,
    defaultSetter: React.Dispatch<React.SetStateAction<string | null>>,
  ) => {
    idsSetter((prev) => {
      if (prev.includes(domainId)) {
        const next = prev.filter((id) => id !== domainId);
        if (defaultValue === domainId) {
          defaultSetter(next[0] ?? null);
        }
        return next;
      }
      const next = [...prev, domainId];
      if (!defaultValue) {
        defaultSetter(domainId);
      }
      return next;
    });
  };

  const handleSaveUser = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);

    if (!fullName.trim()) {
      setFormError("Full name is required.");
      return;
    }
    if (!email.trim() || !email.includes("@")) {
      setFormError("A valid email address is required.");
      return;
    }
    if (password.trim() && password.length < 8) {
      setFormError("Password must be at least 8 characters.");
      return;
    }

    setSubmitting(true);
    try {
      const effectiveDefault =
        defaultDomainId && selectedDomainIds.includes(defaultDomainId)
          ? defaultDomainId
          : (selectedDomainIds[0] ?? null);
      const payload: UserInput = {
        full_name: fullName.trim(),
        email: email.trim().toLowerCase(),
        is_active: isActive,
        role_ids: selectedRoleIds,
        domain_ids: selectedDomainIds,
        default_domain_id: effectiveDefault,
        ...(password.trim() ? { password } : {}),
      };
      if (editingUser) {
        await onUpdateUser(editingUser.id, payload);
      } else {
        await onCreateUser(payload);
      }
      setUserModalOpen(false);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : "Failed to save user.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const openAssignModal = (user: User) => {
    setAssignError(null);
    setAssignModalUser(user);
    setAssignRoleIds(user.role_ids);
  };

  const openDomainModal = (user: User) => {
    setDomainError(null);
    setDomainModalUser(user);
    const userDomains = user.domains ?? [];
    const ids = userDomains.map((d) => d.id);
    setModalDomainIds(ids);
    setModalDefaultDomainId(
      user.default_domain_id ??
        userDomains.find((d) => d.is_default)?.id ??
        ids[0] ??
        null,
    );
  };

  const handleSaveDomainAssignment = async (event: FormEvent) => {
    event.preventDefault();
    if (!domainModalUser) return;
    setDomainError(null);
    setSubmitting(true);
    try {
      const effectiveDefault =
        modalDefaultDomainId && modalDomainIds.includes(modalDefaultDomainId)
          ? modalDefaultDomainId
          : (modalDomainIds[0] ?? null);
      await onAssignDomains(domainModalUser.id, modalDomainIds, effectiveDefault);
      setDomainModalUser(null);
    } catch (err) {
      setDomainError(
        err instanceof Error
          ? err.message
          : "Failed to update department assignments.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveRoleAssignment = async (event: FormEvent) => {
    event.preventDefault();
    if (!assignModalUser) return;
    setAssignError(null);
    setSubmitting(true);
    try {
      await onAssignRoles(assignModalUser.id, assignRoleIds);
      setAssignModalUser(null);
    } catch (err) {
      setAssignError(
        err instanceof Error ? err.message : "Failed to update role assignment.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleActive = async (user: User) => {
    if (user.id === currentUserId && user.is_active) return;
    setBusyUserId(user.id);
    try {
      await onUpdateUser(user.id, {
        full_name: user.full_name,
        email: user.email,
        is_active: !user.is_active,
        role_ids: user.role_ids,
      });
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "Failed to update user status.",
      );
    } finally {
      setBusyUserId(null);
    }
  };

  const handleDeleteUser = async (user: User) => {
    if (user.id === currentUserId) return;
    if (!window.confirm(`Remove user "${user.full_name}" (${user.email})?`)) {
      return;
    }
    setBusyUserId(user.id);
    try {
      await onDeleteUser(user.id);
    } finally {
      setBusyUserId(null);
    }
  };

  return (
    <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-6 py-5">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Users</h2>
          <p className="text-sm text-slate-600">
            Create demo users, manage account status, and assign operational
            roles.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setEditingUser(null);
            setUserModalOpen(true);
          }}
          className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-slate-800"
        >
          <Plus className="h-4 w-4" />
          New User
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/60 px-6 py-3">
        <div className="relative w-full sm:max-w-xs">
          <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name or email..."
            className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pr-3 pl-9 text-sm focus:border-slate-900 focus:outline-none"
          />
        </div>
        <select
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 focus:border-slate-900 focus:outline-none"
        >
          <option value="all">All Roles</option>
          {roles.map((role) => (
            <option key={role.id} value={role.id}>
              {role.name}
            </option>
          ))}
        </select>
      </div>

      {loading ? (
        <div className="p-8 text-center text-sm text-slate-500">
          Loading users...
        </div>
      ) : filteredUsers.length === 0 ? (
        <div className="p-8 text-center text-sm text-slate-500">
          No matching users found.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-semibold tracking-wide text-slate-500 uppercase">
                <th className="px-6 py-3">User</th>
                <th className="px-4 py-3">Assigned Roles</th>
                <th className="px-4 py-3">Departments</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-6 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredUsers.map((user) => {
                const isSelf = user.id === currentUserId;
                const isBusy = busyUserId === user.id;
                const deactivateBlocked = isSelf && user.is_active;
                return (
                <tr key={user.id} className="hover:bg-slate-50/70">
                  <td className="px-6 py-4">
                    <div className="font-medium text-slate-900">
                      {user.full_name}
                    </div>
                    <div className="text-xs text-slate-500">{user.email}</div>
                  </td>
                  <td className="px-4 py-4">
                    {user.role_ids.length === 0 ? (
                      <span className="text-xs text-slate-400">
                        No roles assigned
                      </span>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {user.role_ids.map((roleId) => {
                          const role = roleMap.get(roleId);
                          if (!role) return null;
                          return (
                            <span
                              key={roleId}
                              className="inline-flex items-center rounded-md border border-sky-200 bg-sky-50 px-2 py-0.5 text-xs font-medium text-sky-800"
                            >
                              {role.name}
                            </span>
                          );
                        })}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-4">
                    {!user.domains || user.domains.length === 0 ? (
                      <span className="text-xs text-slate-400">
                        No departments
                      </span>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {user.domains.map((ud) => {
                          const label = domainMap.get(ud.id)?.name ?? ud.name;
                          return (
                            <span
                              key={ud.id}
                              className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium ${
                                ud.is_default
                                  ? "border-indigo-200 bg-indigo-50 text-indigo-800"
                                  : "border-slate-200 bg-slate-50 text-slate-700"
                              }`}
                            >
                              {label}
                              {ud.is_default && (
                                <span className="text-[10px] font-semibold uppercase opacity-75">
                                  · Default
                                </span>
                              )}
                            </span>
                          );
                        })}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-4">
                    <span
                      className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${
                        user.is_active
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      {user.is_active ? "Active" : "Inactive"}
                    </span>
                  </td>
                  <td className="px-6 py-4">
                    <div className="flex items-center justify-end gap-1">
                      <button
                        type="button"
                        onClick={() => openAssignModal(user)}
                        disabled={isBusy}
                        title="Assign roles"
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                      >
                        <ShieldCheck className="h-3.5 w-3.5 text-sky-600" />
                        Roles
                      </button>
                      <button
                        type="button"
                        onClick={() => openDomainModal(user)}
                        disabled={isBusy}
                        title="Assign departments"
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                      >
                        <Building2 className="h-3.5 w-3.5 text-indigo-600" />
                        Depts
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingUser(user);
                          setUserModalOpen(true);
                        }}
                        disabled={isBusy}
                        title="Edit user"
                        className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleToggleActive(user)}
                        disabled={isBusy || deactivateBlocked}
                        title={
                          deactivateBlocked
                            ? "Cannot deactivate your own active account"
                            : user.is_active
                              ? "Deactivate user"
                              : "Activate user"
                        }
                        className={`rounded-lg p-1.5 ${
                          isBusy || deactivateBlocked
                            ? "cursor-not-allowed text-slate-300"
                            : "text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                        }`}
                      >
                        {user.is_active ? (
                          <UserX className="h-4 w-4" />
                        ) : (
                          <UserCheck className="h-4 w-4" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteUser(user)}
                        disabled={isBusy || isSelf}
                        title={
                          isSelf
                            ? "Cannot delete your own active account"
                            : "Delete user"
                        }
                        className={`rounded-lg p-1.5 ${
                          isBusy || isSelf
                            ? "cursor-not-allowed text-slate-300"
                            : "text-slate-500 hover:bg-rose-50 hover:text-rose-600"
                        }`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {userModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg overflow-hidden rounded-xl bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <h3 className="text-lg font-semibold text-slate-900">
                {editingUser ? `Edit "${editingUser.full_name}"` : "Create User"}
              </h3>
              <button
                type="button"
                onClick={() => setUserModalOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleSaveUser} className="space-y-4 px-6 py-5">
              {formError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
                  {formError}
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Full Name *
                </label>
                <input
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g. Morgan Ellis"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                  required
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Email *
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="morgan.ellis@roanoke-gis.demo"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                  required
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  {editingUser ? "New Password (optional)" : "Password (optional)"}
                </label>
                <input
                  type="password"
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={
                    editingUser
                      ? "Leave blank to keep current password"
                      : "Optional — min 8 chars to enable login"
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">
                  Roles
                </label>
                <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
                  {roles.map((role) => (
                    <label
                      key={role.id}
                      className="flex cursor-pointer items-start gap-2.5 text-sm"
                    >
                      <input
                        type="checkbox"
                        checked={selectedRoleIds.includes(role.id)}
                        onChange={() =>
                          toggleRoleSelection(role.id, setSelectedRoleIds)
                        }
                        className="mt-0.5 h-4 w-4 rounded border-slate-300"
                      />
                      <div>
                        <div className="font-medium text-slate-900">
                          {role.name}
                        </div>
                        <div className="text-xs text-slate-500">
                          {role.description}
                        </div>
                      </div>
                    </label>
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <span className="block text-sm font-medium text-slate-700">
                    Departments
                  </span>
                  {selectedDomainIds.length > 0 && (
                    <label className="flex items-center gap-1.5 text-xs text-slate-600">
                      <span>Default:</span>
                      <select
                        value={
                          defaultDomainId &&
                          selectedDomainIds.includes(defaultDomainId)
                            ? defaultDomainId
                            : (selectedDomainIds[0] ?? "")
                        }
                        onChange={(e) => setDefaultDomainId(e.target.value || null)}
                        className="rounded border border-slate-300 bg-white px-2 py-0.5 text-xs text-slate-800"
                      >
                        {selectedDomainIds.map((id) => {
                          const dom = domainMap.get(id);
                          return (
                            <option key={id} value={id}>
                              {dom ? dom.name : id}
                            </option>
                          );
                        })}
                      </select>
                    </label>
                  )}
                </div>
                <div className="grid grid-cols-1 gap-2 rounded-lg border border-slate-200 p-3 sm:grid-cols-2">
                  {domains.map((domain) => (
                    <label
                      key={domain.id}
                      className="flex cursor-pointer items-start gap-2 rounded-md p-1.5 text-sm hover:bg-slate-50"
                    >
                      <input
                        type="checkbox"
                        checked={selectedDomainIds.includes(domain.id)}
                        onChange={() =>
                          toggleDomainSelection(
                            domain.id,
                            setSelectedDomainIds,
                            defaultDomainId,
                            setDefaultDomainId,
                          )
                        }
                        className="mt-0.5 h-4 w-4 rounded border-slate-300"
                      />
                      <div>
                        <div className="font-medium text-slate-900">
                          {domain.name}
                        </div>
                        <div className="font-mono text-[11px] text-slate-500">
                          {domain.code}
                        </div>
                      </div>
                    </label>
                  ))}
                </div>
              </div>

              <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300"
                />
                Account active
              </label>

              <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
                <button
                  type="button"
                  onClick={() => setUserModalOpen(false)}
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
                    : editingUser
                      ? "Save Changes"
                      : "Create User"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {assignModalUser && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md overflow-hidden rounded-xl bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <div>
                <h3 className="text-lg font-semibold text-slate-900">
                  Assign Roles
                </h3>
                <p className="text-xs text-slate-500">
                  {assignModalUser.full_name} ({assignModalUser.email})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAssignModalUser(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form
              onSubmit={handleSaveRoleAssignment}
              className="space-y-4 px-6 py-5"
            >
              {assignError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
                  {assignError}
                </div>
              )}
              <div className="space-y-2">
                {roles.map((role) => (
                  <label
                    key={role.id}
                    className="flex cursor-pointer items-start gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 hover:bg-slate-100/70"
                  >
                    <input
                      type="checkbox"
                      checked={assignRoleIds.includes(role.id)}
                      onChange={() =>
                        toggleRoleSelection(role.id, setAssignRoleIds)
                      }
                      className="mt-0.5 h-4 w-4 rounded border-slate-300"
                    />
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium text-slate-900">
                          {role.name}
                        </span>
                        <span className="font-mono text-[11px] text-slate-500">
                          {role.code}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-slate-600">
                        {role.permissions.length} permission(s)
                      </p>
                    </div>
                  </label>
                ))}
              </div>
              <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
                <button
                  type="button"
                  onClick={() => setAssignModalUser(null)}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  {submitting ? "Updating..." : "Save Role Assignment"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {domainModalUser && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md overflow-hidden rounded-xl bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <div>
                <h3 className="text-lg font-semibold text-slate-900">
                  Assign Departments
                </h3>
                <p className="text-xs text-slate-500">
                  {domainModalUser.full_name} ({domainModalUser.email})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDomainModalUser(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleSaveDomainAssignment} className="space-y-4 p-6">
              {domainError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
                  {domainError}
                </div>
              )}
              <div className="space-y-2">
                {domains.map((domain) => (
                  <label
                    key={domain.id}
                    className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-slate-200 p-3 hover:bg-slate-50"
                  >
                    <input
                      type="checkbox"
                      checked={modalDomainIds.includes(domain.id)}
                      onChange={() =>
                        toggleDomainSelection(
                          domain.id,
                          setModalDomainIds,
                          modalDefaultDomainId,
                          setModalDefaultDomainId,
                        )
                      }
                      className="mt-0.5 h-4 w-4 rounded border-slate-300"
                    />
                    <div className="flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium text-slate-900">
                          {domain.name}
                        </span>
                        <span className="font-mono text-[11px] text-slate-500">
                          {domain.code}
                        </span>
                      </div>
                      {domain.description && (
                        <p className="mt-0.5 text-xs text-slate-600">
                          {domain.description}
                        </p>
                      )}
                    </div>
                  </label>
                ))}
              </div>
              {modalDomainIds.length > 0 && (
                <label className="block text-sm">
                  <span className="mb-1 block font-medium text-slate-700">
                    Default Department
                  </span>
                  <select
                    value={
                      modalDefaultDomainId &&
                      modalDomainIds.includes(modalDefaultDomainId)
                        ? modalDefaultDomainId
                        : (modalDomainIds[0] ?? "")
                    }
                    onChange={(e) =>
                      setModalDefaultDomainId(e.target.value || null)
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                  >
                    {modalDomainIds.map((id) => {
                      const dom = domainMap.get(id);
                      return (
                        <option key={id} value={id}>
                          {dom ? `${dom.name} (${dom.code})` : id}
                        </option>
                      );
                    })}
                  </select>
                </label>
              )}
              <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
                <button
                  type="button"
                  onClick={() => setDomainModalUser(null)}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  {submitting ? "Updating..." : "Save Departments"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
