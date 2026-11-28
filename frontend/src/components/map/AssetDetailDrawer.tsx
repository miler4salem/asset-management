import { useEffect, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  Calendar,
  ClipboardCheck,
  Info,
  MapPin,
  Pencil,
  Plus,
  Trash2,
  Wrench,
  X,
} from "lucide-react";
import {
  createAssetInspection,
  createWorkOrder,
  deleteInspection,
  deleteWorkOrder,
  updateWorkOrder,
} from "../../api/gis";
import type { AuthUser } from "../../types/admin";
import type {
  AssetDetail,
  AssetStatus,
  WorkOrderPriority,
  WorkOrderStatus,
} from "../../types/gis";

type DrawerTab = "details" | "inspections" | "work-orders";

interface AssetDetailDrawerProps {
  asset: AssetDetail | null;
  loading: boolean;
  currentUser: AuthUser;
  onClose: () => void;
  onEditAsset: (asset: AssetDetail) => void;
  onDeleteAsset: (asset: AssetDetail) => Promise<void>;
  onRefreshAsset: (assetId: string) => Promise<void>;
  onNotify: (kind: "success" | "error", text: string) => void;
}

const STATUS_BADGE: Record<AssetStatus, { label: string; className: string }> = {
  active: {
    label: "Active",
    className: "border-emerald-200 bg-emerald-50 text-emerald-700",
  },
  needs_repair: {
    label: "Needs Repair",
    className: "border-amber-200 bg-amber-50 text-amber-800",
  },
  out_of_service: {
    label: "Out of Service",
    className: "border-rose-200 bg-rose-50 text-rose-700",
  },
  retired: {
    label: "Retired",
    className: "border-slate-200 bg-slate-100 text-slate-600",
  },
};

const PRIORITY_BADGE: Record<WorkOrderPriority, string> = {
  low: "bg-slate-100 text-slate-700",
  medium: "bg-sky-50 text-sky-700",
  high: "bg-amber-50 text-amber-800",
  critical: "bg-rose-50 text-rose-700",
};

function conditionBadgeClass(score: number | null): string {
  if (score === null) return "border-slate-200 bg-slate-100 text-slate-600";
  if (score >= 4) return "border-emerald-200 bg-emerald-50 text-emerald-700";
  if (score === 3) return "border-amber-200 bg-amber-50 text-amber-800";
  return "border-rose-200 bg-rose-50 text-rose-700";
}

function formatDateTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

export function AssetDetailDrawer({
  asset,
  loading,
  currentUser,
  onClose,
  onEditAsset,
  onDeleteAsset,
  onRefreshAsset,
  onNotify,
}: AssetDetailDrawerProps) {
  const [activeTab, setActiveTab] = useState<DrawerTab>("details");

  // Inspection form state
  const [score, setScore] = useState(4);
  const [inspectorName, setInspectorName] = useState("");
  const [inspectionNotes, setInspectionNotes] = useState("");
  const [savingInspection, setSavingInspection] = useState(false);

  // Work Order form state
  const [woTitle, setWoTitle] = useState("");
  const [woPriority, setWoPriority] = useState<WorkOrderPriority>("medium");
  const [woDueDate, setWoDueDate] = useState("");
  const [woEstimatedCost, setWoEstimatedCost] = useState("");
  const [woInspectionId, setWoInspectionId] = useState("");
  const [woDescription, setWoDescription] = useState("");
  const [savingWorkOrder, setSavingWorkOrder] = useState(false);
  const [busyItemId, setBusyItemId] = useState<string | null>(null);

  const canWriteAssets = currentUser.permissions.includes("assets:write");
  const canCreateInspections =
    currentUser.permissions.includes("inspections:create");
  const canManageWorkOrders =
    currentUser.permissions.includes("work_orders:manage");

  useEffect(() => {
    setActiveTab("details");
    setScore(4);
    setInspectorName("");
    setInspectionNotes("");
    setWoTitle("");
    setWoPriority("medium");
    setWoDueDate("");
    setWoEstimatedCost("");
    setWoInspectionId("");
    setWoDescription("");
  }, [asset?.id]);

  if (!asset && !loading) {
    return null;
  }

  const handleLogInspection = async (event: FormEvent) => {
    event.preventDefault();
    if (!asset) return;
    setSavingInspection(true);
    try {
      await createAssetInspection(asset.id, {
        condition_score: score,
        inspector_name: inspectorName.trim() || null,
        notes: inspectionNotes.trim() || null,
      });
      setInspectionNotes("");
      setInspectorName("");
      await onRefreshAsset(asset.id);
      onNotify("success", `Logged inspection (score ${score}/5) for ${asset.asset_tag}.`);
    } catch (error) {
      onNotify(
        "error",
        error instanceof Error ? error.message : "Failed to log inspection.",
      );
    } finally {
      setSavingInspection(false);
    }
  };

  const handleDeleteInspection = async (inspectionId: string) => {
    if (!asset) return;
    if (!window.confirm("Delete this inspection record? Condition score will recompute.")) {
      return;
    }
    setBusyItemId(inspectionId);
    try {
      await deleteInspection(inspectionId);
      await onRefreshAsset(asset.id);
      onNotify("success", "Inspection removed.");
    } catch (error) {
      onNotify(
        "error",
        error instanceof Error ? error.message : "Failed to delete inspection.",
      );
    } finally {
      setBusyItemId(null);
    }
  };

  const handleCreateWorkOrder = async (event: FormEvent) => {
    event.preventDefault();
    if (!asset) return;
    if (!woTitle.trim()) {
      onNotify("error", "Work order title is required.");
      return;
    }

    let costNum: number | null = null;
    if (woEstimatedCost.trim()) {
      const parsed = Number(woEstimatedCost);
      if (!Number.isFinite(parsed) || parsed < 0) {
        onNotify("error", "Estimated cost must be a non-negative number.");
        return;
      }
      costNum = parsed;
    }

    setSavingWorkOrder(true);
    try {
      await createWorkOrder({
        asset_id: asset.id,
        inspection_id: woInspectionId || null,
        title: woTitle.trim(),
        description: woDescription.trim() || null,
        priority: woPriority,
        status: "open",
        estimated_cost: costNum,
        due_date: woDueDate || null,
      });
      setWoTitle("");
      setWoDescription("");
      setWoEstimatedCost("");
      setWoDueDate("");
      setWoInspectionId("");
      await onRefreshAsset(asset.id);
      onNotify("success", `Created work order on ${asset.asset_tag}.`);
    } catch (error) {
      onNotify(
        "error",
        error instanceof Error ? error.message : "Failed to create work order.",
      );
    } finally {
      setSavingWorkOrder(false);
    }
  };

  const handleChangeWorkOrderStatus = async (
    workOrderId: string,
    nextStatus: WorkOrderStatus,
  ) => {
    if (!asset) return;
    setBusyItemId(workOrderId);
    try {
      await updateWorkOrder(workOrderId, { status: nextStatus });
      await onRefreshAsset(asset.id);
      onNotify("success", `Work order status updated to "${nextStatus.replaceAll("_", " ")}".`);
    } catch (error) {
      onNotify(
        "error",
        error instanceof Error ? error.message : "Failed to update work order.",
      );
    } finally {
      setBusyItemId(null);
    }
  };

  const handleDeleteWorkOrder = async (workOrderId: string) => {
    if (!asset) return;
    if (!window.confirm("Delete this work order?")) {
      return;
    }
    setBusyItemId(workOrderId);
    try {
      await deleteWorkOrder(workOrderId);
      await onRefreshAsset(asset.id);
      onNotify("success", "Work order deleted.");
    } catch (error) {
      onNotify(
        "error",
        error instanceof Error ? error.message : "Failed to delete work order.",
      );
    } finally {
      setBusyItemId(null);
    }
  };

  const handleDeleteAssetClick = async () => {
    if (!asset) return;
    if (
      !window.confirm(
        `Delete asset "${asset.name}" (${asset.asset_tag}) and all its inspections/work orders?`,
      )
    ) {
      return;
    }
    await onDeleteAsset(asset);
  };

  const schemaKeys = new Set(asset?.asset_type.field_schema.map((f) => f.key) ?? []);
  const extraAttributeEntries = asset
    ? Object.entries(asset.attributes).filter(([k]) => !schemaKeys.has(k))
    : [];

  return (
    <aside className="flex h-full w-full flex-col border-l border-slate-200 bg-white shadow-xl lg:w-[410px] lg:shrink-0">
      {loading && !asset ? (
        <div className="flex flex-1 items-center justify-center p-6 text-sm text-slate-500">
          Loading asset details...
        </div>
      ) : asset ? (
        <>
          <div className="border-b border-slate-200 bg-slate-50/80 px-5 py-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded bg-slate-900 px-2 py-0.5 font-mono text-xs font-semibold text-white">
                    {asset.asset_tag}
                  </span>
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-xs font-medium text-slate-700">
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: asset.asset_type.color }}
                    />
                    {asset.asset_type.label}
                  </span>
                </div>
                <h3 className="mt-2 truncate text-base font-semibold text-slate-900">
                  {asset.name}
                </h3>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${STATUS_BADGE[asset.status].className}`}
                  >
                    {STATUS_BADGE[asset.status].label}
                  </span>
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${conditionBadgeClass(asset.condition_score)}`}
                  >
                    {asset.condition_score !== null
                      ? `Condition ${asset.condition_score}/5`
                      : "Uninspected"}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-1">
                {canWriteAssets && (
                  <>
                    <button
                      type="button"
                      onClick={() => onEditAsset(asset)}
                      title="Edit asset"
                      className="rounded-lg p-1.5 text-slate-500 hover:bg-white hover:text-slate-900"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteAssetClick()}
                      title="Delete asset"
                      className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  title="Close drawer"
                  className="rounded-lg p-1.5 text-slate-500 hover:bg-white hover:text-slate-900"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-3 gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setActiveTab("details")}
                className={`inline-flex items-center justify-center gap-1 rounded-md px-2 py-1.5 text-xs font-medium transition ${
                  activeTab === "details"
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <Info className="h-3.5 w-3.5" />
                Details
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("inspections")}
                className={`inline-flex items-center justify-center gap-1 rounded-md px-2 py-1.5 text-xs font-medium transition ${
                  activeTab === "inspections"
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <ClipboardCheck className="h-3.5 w-3.5" />
                Insp. ({asset.inspections.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("work-orders")}
                className={`inline-flex items-center justify-center gap-1 rounded-md px-2 py-1.5 text-xs font-medium transition ${
                  activeTab === "work-orders"
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <Wrench className="h-3.5 w-3.5" />
                WO ({asset.work_orders.length})
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-5">
            {activeTab === "details" && (
              <div className="space-y-5">
                <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 text-slate-500">
                      <MapPin className="h-3.5 w-3.5" /> Coordinates
                    </span>
                    <span className="font-mono text-slate-800">
                      {asset.latitude.toFixed(5)}, {asset.longitude.toFixed(5)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 text-slate-500">
                      <Calendar className="h-3.5 w-3.5" /> Installed
                    </span>
                    <span className="text-slate-800">
                      {asset.install_date ?? "Not recorded"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">Last Updated</span>
                    <span className="text-slate-800">
                      {formatDateTime(asset.updated_at)}
                    </span>
                  </div>
                </div>

                <div>
                  <h4 className="mb-2.5 text-xs font-semibold tracking-wide text-slate-500 uppercase">
                    Asset Attributes
                  </h4>
                  {asset.asset_type.field_schema.length === 0 &&
                  extraAttributeEntries.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      No custom attribute fields defined for this asset type.
                    </p>
                  ) : (
                    <dl className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
                      {asset.asset_type.field_schema.map((field) => {
                        const raw = asset.attributes[field.key];
                        let display = "—";
                        if (field.type === "boolean") {
                          display = raw === true ? "Yes" : raw === false ? "No" : "—";
                        } else if (
                          raw !== undefined &&
                          raw !== null &&
                          String(raw) !== ""
                        ) {
                          display = String(raw);
                        }
                        return (
                          <div
                            key={field.key}
                            className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                          >
                            <dt className="text-slate-500">{field.label}</dt>
                            <dd className="font-medium text-slate-900">
                              {display}
                            </dd>
                          </div>
                        );
                      })}
                      {extraAttributeEntries.map(([key, value]) => (
                        <div
                          key={key}
                          className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                        >
                          <dt className="font-mono text-slate-500">{key}</dt>
                          <dd className="font-medium text-slate-900">
                            {value === null || value === undefined
                              ? "—"
                              : String(value)}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  )}
                </div>
              </div>
            )}

            {activeTab === "inspections" && (
              <div className="space-y-5">
                {canCreateInspections && (
                  <form
                    onSubmit={handleLogInspection}
                    className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/80 p-4"
                  >
                    <div className="flex items-center justify-between">
                      <h4 className="text-xs font-semibold tracking-wide text-slate-700 uppercase">
                        Log Field Inspection
                      </h4>
                      <span className="text-[11px] text-slate-500">
                        Syncs condition automatically
                      </span>
                    </div>

                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-slate-700">
                        Condition Score (1 = Critical, 5 = Excellent)
                      </label>
                      <div className="grid grid-cols-5 gap-1.5">
                        {[1, 2, 3, 4, 5].map((n) => (
                          <button
                            key={n}
                            type="button"
                            onClick={() => setScore(n)}
                            className={`rounded-lg border py-1.5 text-xs font-semibold transition ${
                              score === n
                                ? "border-slate-900 bg-slate-900 text-white"
                                : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                            }`}
                          >
                            {n}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700">
                        Inspector Name
                      </label>
                      <input
                        type="text"
                        value={inspectorName}
                        onChange={(e) => setInspectorName(e.target.value)}
                        placeholder={`${currentUser.full_name} (default)`}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs focus:border-slate-900 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700">
                        Field Notes
                      </label>
                      <textarea
                        rows={2}
                        value={inspectionNotes}
                        onChange={(e) => setInspectionNotes(e.target.value)}
                        placeholder="Observations, flow readings, structural condition..."
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs focus:border-slate-900 focus:outline-none"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={savingInspection}
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {savingInspection ? "Saving..." : "Submit Inspection"}
                    </button>
                  </form>
                )}

                {asset.inspections.length === 0 ? (
                  <p className="text-center text-xs text-slate-500">
                    No inspections recorded for this asset yet.
                  </p>
                ) : (
                  <ul className="space-y-2.5">
                    {asset.inspections.map((insp) => (
                      <li
                        key={insp.id}
                        className="rounded-xl border border-slate-200 bg-white p-3.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-2">
                              <span
                                className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${conditionBadgeClass(insp.condition_score)}`}
                              >
                                Score {insp.condition_score}/5
                              </span>
                              <span className="text-xs font-medium text-slate-900">
                                {insp.inspector_name}
                              </span>
                            </div>
                            <div className="mt-1 text-[11px] text-slate-500">
                              {formatDateTime(insp.inspected_at)}
                            </div>
                          </div>
                          {canCreateInspections && (
                            <button
                              type="button"
                              onClick={() => void handleDeleteInspection(insp.id)}
                              disabled={busyItemId === insp.id}
                              title="Delete inspection"
                              className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                        {insp.notes && (
                          <p className="mt-2 text-xs leading-relaxed text-slate-700">
                            {insp.notes}
                          </p>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {activeTab === "work-orders" && (
              <div className="space-y-5">
                {canManageWorkOrders && (
                  <form
                    onSubmit={handleCreateWorkOrder}
                    className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/80 p-4"
                  >
                    <h4 className="text-xs font-semibold tracking-wide text-slate-700 uppercase">
                      Create Work Order
                    </h4>

                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700">
                        Title *
                      </label>
                      <input
                        type="text"
                        value={woTitle}
                        onChange={(e) => setWoTitle(e.target.value)}
                        placeholder="e.g. Replace corroded nozzle cap"
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs focus:border-slate-900 focus:outline-none"
                        required
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-700">
                          Priority
                        </label>
                        <select
                          value={woPriority}
                          onChange={(e) =>
                            setWoPriority(e.target.value as WorkOrderPriority)
                          }
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-slate-900 focus:outline-none"
                        >
                          <option value="low">Low</option>
                          <option value="medium">Medium</option>
                          <option value="high">High</option>
                          <option value="critical">Critical</option>
                        </select>
                      </div>

                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-700">
                          Due Date
                        </label>
                        <input
                          type="date"
                          value={woDueDate}
                          onChange={(e) => setWoDueDate(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-slate-900 focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-700">
                          Est. Cost ($)
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={woEstimatedCost}
                          onChange={(e) => setWoEstimatedCost(e.target.value)}
                          placeholder="0.00"
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-slate-900 focus:outline-none"
                        />
                      </div>

                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-700">
                          Linked Inspection
                        </label>
                        <select
                          value={woInspectionId}
                          onChange={(e) => setWoInspectionId(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-slate-900 focus:outline-none"
                        >
                          <option value="">None (Standalone)</option>
                          {asset.inspections.map((insp) => (
                            <option key={insp.id} value={insp.id}>
                              Score {insp.condition_score}/5 ·{" "}
                              {new Date(insp.inspected_at).toLocaleDateString()}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700">
                        Description
                      </label>
                      <textarea
                        rows={2}
                        value={woDescription}
                        onChange={(e) => setWoDescription(e.target.value)}
                        placeholder="Scope of repair, crew notes..."
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs focus:border-slate-900 focus:outline-none"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={savingWorkOrder}
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {savingWorkOrder ? "Creating..." : "Create Work Order"}
                    </button>
                  </form>
                )}

                {asset.work_orders.length === 0 ? (
                  <p className="text-center text-xs text-slate-500">
                    No work orders on this asset yet.
                  </p>
                ) : (
                  <ul className="space-y-2.5">
                    {asset.work_orders.map((wo) => (
                      <li
                        key={wo.id}
                        className="rounded-xl border border-slate-200 bg-white p-3.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${PRIORITY_BADGE[wo.priority]}`}
                              >
                                {wo.priority}
                              </span>
                              {wo.is_overdue && (
                                <span className="inline-flex items-center gap-1 rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">
                                  <AlertTriangle className="h-3 w-3" />
                                  Overdue
                                </span>
                              )}
                            </div>
                            <h5 className="mt-1 text-xs font-semibold text-slate-900">
                              {wo.title}
                            </h5>
                          </div>
                          {canManageWorkOrders && (
                            <button
                              type="button"
                              onClick={() => void handleDeleteWorkOrder(wo.id)}
                              disabled={busyItemId === wo.id}
                              title="Delete work order"
                              className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>

                        {wo.description && (
                          <p className="mt-1.5 text-xs text-slate-600">
                            {wo.description}
                          </p>
                        )}

                        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-[11px] text-slate-500">
                          <div className="flex flex-wrap gap-2">
                            {wo.due_date && <span>Due: {wo.due_date}</span>}
                            {wo.estimated_cost !== null && (
                              <span>
                                Est: ${wo.estimated_cost.toLocaleString()}
                              </span>
                            )}
                          </div>

                          {canManageWorkOrders ? (
                            <select
                              value={wo.status}
                              disabled={busyItemId === wo.id}
                              onChange={(e) =>
                                void handleChangeWorkOrderStatus(
                                  wo.id,
                                  e.target.value as WorkOrderStatus,
                                )
                              }
                              className="rounded-md border border-slate-300 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-800 focus:border-slate-900 focus:outline-none"
                            >
                              <option value="open">Open</option>
                              <option value="in_progress">In Progress</option>
                              <option value="completed">Completed</option>
                              <option value="cancelled">Cancelled</option>
                            </select>
                          ) : (
                            <span className="rounded bg-slate-100 px-2 py-0.5 font-medium text-slate-700 capitalize">
                              {wo.status.replaceAll("_", " ")}
                            </span>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        </>
      ) : null}
    </aside>
  );
}
