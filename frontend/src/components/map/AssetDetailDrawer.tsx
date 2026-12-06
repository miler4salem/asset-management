import {
  AlertTriangle,
  ArrowUpRight,
  Calendar,
  ClipboardCheck,
  MapPin,
  Pencil,
  Plus,
  Trash2,
  Wrench,
  X,
} from "lucide-react";
import type { AuthUser } from "../../types/admin";
import type { AssetDetail, OperationsSection } from "../../types/gis";
import {
  ASSET_STATUS_BADGE,
  conditionBadgeClass,
  formatDateTime,
} from "../../utils/format";

interface AssetDetailDrawerProps {
  asset: AssetDetail | null;
  loading: boolean;
  currentUser: AuthUser;
  onClose: () => void;
  onEditAsset: (asset: AssetDetail) => void;
  onDeleteAsset: (asset: AssetDetail) => Promise<void>;
  onOpenInOperations: (target: {
    section: OperationsSection;
    assetId: string;
    assetLabel: string;
    action?: "log-inspection" | "create-work-order";
  }) => void;
}

export function AssetDetailDrawer({
  asset,
  loading,
  currentUser,
  onClose,
  onEditAsset,
  onDeleteAsset,
  onOpenInOperations,
}: AssetDetailDrawerProps) {
  const canWriteAssets = currentUser.permissions.includes("assets:write");
  const canCreateInspections =
    currentUser.permissions.includes("inspections:create");
  const canManageWorkOrders =
    currentUser.permissions.includes("work_orders:manage");

  if (!asset && !loading) {
    return null;
  }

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

  const schemaKeys = new Set(
    asset?.asset_type.field_schema.map((f) => f.key) ?? [],
  );
  const extraAttributeEntries = asset
    ? Object.entries(asset.attributes).filter(([k]) => !schemaKeys.has(k))
    : [];

  const completedInspections =
    asset?.inspections.filter((insp) => insp.status === "completed") ?? [];
  const scheduledInspections =
    asset?.inspections.filter((insp) => insp.status === "scheduled") ?? [];
  const latestInspection = completedInspections[0] ?? null;
  const openWorkOrders =
    asset?.work_orders.filter(
      (wo) => wo.status === "open" || wo.status === "in_progress",
    ) ?? [];
  const overdueWorkOrders = openWorkOrders.filter((wo) => wo.is_overdue);
  const assetLabel = asset ? `${asset.asset_tag} · ${asset.name}` : "";

  return (
    <aside className="flex h-full w-full flex-col border-l border-slate-200 bg-white shadow-xl lg:w-[400px] lg:shrink-0">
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
                    className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${ASSET_STATUS_BADGE[asset.status].className}`}
                  >
                    {ASSET_STATUS_BADGE[asset.status].label}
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
          </div>

          <div className="flex-1 space-y-5 overflow-y-auto p-5">
            {/* Spatial & Lifecycle Metadata */}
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

            {/* Custom Type Attributes */}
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
                      display =
                        raw === true ? "Yes" : raw === false ? "No" : "—";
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
                        <dd className="font-medium text-slate-900">{display}</dd>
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

            {/* Operations Links for Inspections & Work Orders */}
            <div className="space-y-3">
              <h4 className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
                Operations
              </h4>

              {/* Inspections Summary Card */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                    <ClipboardCheck className="h-4 w-4 text-sky-600" />
                    Inspections
                  </div>
                  <span className="rounded-full bg-white px-2 py-0.5 text-xs font-semibold text-slate-700 ring-1 ring-slate-200">
                    {completedInspections.length} completed
                    {scheduledInspections.length > 0
                      ? ` · ${scheduledInspections.length} scheduled`
                      : ""}
                  </span>
                </div>
                <p className="mt-1.5 text-xs text-slate-600">
                  {latestInspection
                    ? `Latest: Score ${latestInspection.condition_score ?? "—"}/5 by ${latestInspection.inspector_name}${latestInspection.inspected_at ? ` (${new Date(latestInspection.inspected_at).toLocaleDateString()})` : ""}`
                    : scheduledInspections.length > 0
                      ? `${scheduledInspections.length} scheduled inspection(s) pending in Operations.`
                      : "No inspections logged yet for this asset."}
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      onOpenInOperations({
                        section: "inspections",
                        assetId: asset.id,
                        assetLabel,
                      })
                    }
                    className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100"
                  >
                    History
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </button>
                  {canCreateInspections && (
                    <button
                      type="button"
                      onClick={() =>
                        onOpenInOperations({
                          section: "inspections",
                          assetId: asset.id,
                          assetLabel,
                          action: "log-inspection",
                        })
                      }
                      className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-white transition hover:bg-slate-800"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Log Inspection
                    </button>
                  )}
                </div>
              </div>

              {/* Work Orders Summary Card */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                    <Wrench className="h-4 w-4 text-amber-600" />
                    Work Orders
                  </div>
                  <div className="flex items-center gap-1.5">
                    {overdueWorkOrders.length > 0 && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-700">
                        <AlertTriangle className="h-3 w-3" />
                        {overdueWorkOrders.length} overdue
                      </span>
                    )}
                    <span className="rounded-full bg-white px-2 py-0.5 text-xs font-semibold text-slate-700 ring-1 ring-slate-200">
                      {openWorkOrders.length} active / {asset.work_orders.length}{" "}
                      total
                    </span>
                  </div>
                </div>
                <p className="mt-1.5 text-xs text-slate-600">
                  {openWorkOrders.length > 0
                    ? `Next active: "${openWorkOrders[0].title}"`
                    : "No open or in-progress work orders."}
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      onOpenInOperations({
                        section: "work-orders",
                        assetId: asset.id,
                        assetLabel,
                      })
                    }
                    className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100"
                  >
                    Manage WOs
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </button>
                  {canManageWorkOrders && (
                    <button
                      type="button"
                      onClick={() =>
                        onOpenInOperations({
                          section: "work-orders",
                          assetId: asset.id,
                          assetLabel,
                          action: "create-work-order",
                        })
                      }
                      className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-white transition hover:bg-slate-800"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      New Work Order
                    </button>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={() =>
                  onOpenInOperations({
                    section: "assets",
                    assetId: asset.id,
                    assetLabel,
                  })
                }
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
              >
                Open Asset in Operations Directory
                <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </>
      ) : null}
    </aside>
  );
}
