import { useMemo, useState } from "react";
import { Archive, ArchiveRestore, Pencil, Plus, Search, Trash2 } from "lucide-react";
import type { AssetType, AssetTypeInput } from "../../types/admin";
import { AssetTypeModal } from "./AssetTypeModal";

interface AssetTypesPanelProps {
  assetTypes: AssetType[];
  loading: boolean;
  canManageAssetTypes?: boolean;
  onCreate: (input: AssetTypeInput) => Promise<void>;
  onUpdate: (id: string, input: AssetTypeInput) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onNotify: (kind: "success" | "error", text: string) => void;
}

export function AssetTypesPanel({
  assetTypes,
  loading,
  canManageAssetTypes = true,
  onCreate,
  onUpdate,
  onDelete,
  onNotify,
}: AssetTypesPanelProps) {
  const [search, setSearch] = useState("");
  const [showArchived, setShowArchived] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingType, setEditingType] = useState<AssetType | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return assetTypes.filter((item) => {
      if (!showArchived && !item.is_active) return false;
      if (!query) return true;
      return (
        item.label.toLowerCase().includes(query) ||
        item.code.toLowerCase().includes(query) ||
        (item.description ?? "").toLowerCase().includes(query)
      );
    });
  }, [assetTypes, search, showArchived]);

  const openCreateModal = () => {
    setEditingType(null);
    setModalOpen(true);
  };

  const openEditModal = (item: AssetType) => {
    setEditingType(item);
    setModalOpen(true);
  };

  const handleModalSubmit = async (input: AssetTypeInput) => {
    if (editingType) {
      await onUpdate(editingType.id, input);
    } else {
      await onCreate(input);
    }
  };

  const handleToggleArchive = async (item: AssetType) => {
    setBusyId(item.id);
    try {
      await onUpdate(item.id, {
        code: item.code,
        label: item.label,
        description: item.description,
        geometry_type: item.geometry_type,
        color: item.color,
        field_schema: item.field_schema,
        is_active: !item.is_active,
      });
    } catch (error) {
      onNotify(
        "error",
        error instanceof Error ? error.message : "Could not update asset type.",
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (item: AssetType) => {
    if (item.asset_count > 0) return;
    if (
      !window.confirm(
        `Permanently delete asset type "${item.label}" (${item.code})?`,
      )
    ) {
      return;
    }
    setBusyId(item.id);
    try {
      await onDelete(item.id);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-6 py-5">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Asset Types</h2>
          <p className="text-sm text-slate-600">
            Create, edit, archive, or remove Supervisor-defined asset schemas.
          </p>
        </div>
        {canManageAssetTypes ? (
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-slate-800"
          >
            <Plus className="h-4 w-4" />
            New Asset Type
          </button>
        ) : (
          <span className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-medium text-slate-600">
            Read-only
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/60 px-6 py-3">
        <div className="relative w-full sm:max-w-xs">
          <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search types or codes..."
            className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pr-3 pl-9 text-sm focus:border-slate-900 focus:outline-none"
          />
        </div>
        <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
          <input
            type="checkbox"
            checked={showArchived}
            onChange={(e) => setShowArchived(e.target.checked)}
            className="h-4 w-4 rounded border-slate-300"
          />
          Show archived types
        </label>
      </div>

      {loading ? (
        <div className="p-8 text-center text-sm text-slate-500">
          Loading asset types...
        </div>
      ) : filtered.length === 0 ? (
        <div className="p-8 text-center text-sm text-slate-500">
          No matching asset types found.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-semibold tracking-wide text-slate-500 uppercase">
                <th className="px-6 py-3">Type</th>
                <th className="px-4 py-3">Geometry</th>
                <th className="px-4 py-3">Custom Fields</th>
                <th className="px-4 py-3 text-right">Assets</th>
                <th className="px-4 py-3">Status</th>
                {canManageAssetTypes && (
                  <th className="px-6 py-3 text-right">Actions</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((item) => {
                const isBusy = busyId === item.id;
                const deleteDisabled = isBusy || item.asset_count > 0;
                return (
                  <tr key={item.id} className="hover:bg-slate-50/70">
                    <td className="px-6 py-4">
                      <div className="flex items-start gap-3">
                        <span
                          className="mt-1 h-3.5 w-3.5 shrink-0 rounded-full ring-2 ring-slate-200"
                          style={{ backgroundColor: item.color }}
                        />
                        <div>
                          <div className="font-medium text-slate-900">
                            {item.label}
                          </div>
                          <div className="font-mono text-xs text-slate-500">
                            {item.code}
                          </div>
                          {item.description && (
                            <div className="mt-0.5 max-w-sm text-xs text-slate-500">
                              {item.description}
                            </div>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-4">
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                        {item.geometry_type}
                      </span>
                    </td>
                    <td className="px-4 py-4">
                      {item.field_schema.length === 0 ? (
                        <span className="text-xs text-slate-400">None</span>
                      ) : (
                        <div className="flex max-w-xs flex-wrap gap-1">
                          {item.field_schema.map((field) => (
                            <span
                              key={field.key}
                              className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs text-slate-700"
                            >
                              {field.label}
                              <span className="ml-1 text-[10px] text-slate-400">
                                ({field.type})
                              </span>
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-4 text-right font-mono text-xs font-semibold text-slate-700">
                      {item.asset_count}
                    </td>
                    <td className="px-4 py-4">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${
                          item.is_active
                            ? "bg-emerald-50 text-emerald-700"
                            : "bg-slate-100 text-slate-600"
                        }`}
                      >
                        {item.is_active ? "Active" : "Archived"}
                      </span>
                    </td>
                    {canManageAssetTypes && (
                      <td className="px-6 py-4">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => openEditModal(item)}
                            disabled={isBusy}
                            title="Edit asset type"
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleToggleArchive(item)}
                            disabled={isBusy}
                            title={item.is_active ? "Archive type" : "Restore type"}
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                          >
                            {item.is_active ? (
                              <Archive className="h-4 w-4" />
                            ) : (
                              <ArchiveRestore className="h-4 w-4" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDelete(item)}
                            disabled={deleteDisabled}
                            title={
                              item.asset_count > 0
                                ? `Cannot delete while ${item.asset_count} asset(s) use this type`
                                : "Delete asset type"
                            }
                            className={`rounded-lg p-1.5 ${
                              deleteDisabled
                                ? "cursor-not-allowed text-slate-300"
                                : "text-slate-500 hover:bg-rose-50 hover:text-rose-600"
                            }`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <AssetTypeModal
        isOpen={modalOpen}
        initialData={editingType}
        onClose={() => setModalOpen(false)}
        onSubmit={handleModalSubmit}
      />
    </section>
  );
}
