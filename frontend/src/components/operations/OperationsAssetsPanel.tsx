import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Download,
  MapPin,
  Pencil,
  RotateCcw,
  Search,
  Wrench,
  X,
} from "lucide-react";
import {
  downloadAssetsExport,
  fetchAssetDetail,
  fetchAssetsList,
  updateAsset,
} from "../../api/gis";
import type { AssetType, AuthUser } from "../../types/admin";
import type {
  AssetDetail,
  AssetListParams,
  AssetStatus,
  AssetSummary,
  AssetUpdateInput,
} from "../../types/gis";
import {
  ASSET_STATUS_BADGE,
  conditionBadgeClass,
  formatDateTime,
} from "../../utils/format";
import { AssetFormModal } from "../map/AssetFormModal";

type ConditionBucket = "all" | "poor" | "fair" | "good";

const PAGE_SIZE = 20;

interface OperationsAssetsPanelProps {
  assetTypes: AssetType[];
  currentUser: AuthUser;
  scopedAssetId: string | null;
  initialSearch?: string;
  refreshKey: number;
  onSelectScopedAsset: (assetId: string | null, assetLabel?: string) => void;
  onLocateOnMap: (assetId: string) => void;
  onJumpToInspections: (
    asset: { id: string; label: string },
    openForm: boolean,
  ) => void;
  onJumpToWorkOrders: (
    asset: { id: string; label: string },
    openForm: boolean,
  ) => void;
  onMutated: () => Promise<void>;
  onNotify: (kind: "success" | "error", text: string) => void;
}

export function OperationsAssetsPanel({
  assetTypes,
  currentUser,
  scopedAssetId,
  initialSearch = "",
  refreshKey,
  onSelectScopedAsset,
  onLocateOnMap,
  onJumpToInspections,
  onJumpToWorkOrders,
  onMutated,
  onNotify,
}: OperationsAssetsPanelProps) {
  const canWriteAssets = currentUser.permissions.includes("assets:write");
  const canCreateInspections =
    currentUser.permissions.includes("inspections:create");
  const canManageWorkOrders =
    currentUser.permissions.includes("work_orders:manage");
  const canExportData = currentUser.permissions.includes("data:export");

  const [searchInput, setSearchInput] = useState(initialSearch);
  const [debouncedSearch, setDebouncedSearch] = useState(initialSearch.trim());
  const [selectedTypeCode, setSelectedTypeCode] = useState<string>("all");
  const [selectedStatus, setSelectedStatus] = useState<string>("all");
  const [conditionBucket, setConditionBucket] =
    useState<ConditionBucket>("all");
  const [offset, setOffset] = useState(0);

  const [items, setItems] = useState<AssetSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState<"geojson" | "csv" | null>(null);

  const [focusedAsset, setFocusedAsset] = useState<AssetDetail | null>(null);
  const [loadingFocused, setLoadingFocused] = useState(false);
  const [editingAsset, setEditingAsset] = useState<AssetDetail | null>(null);

  const listReqIdRef = useRef(0);
  const detailReqIdRef = useRef(0);

  useEffect(() => {
    setSearchInput(initialSearch);
    setDebouncedSearch(initialSearch.trim());
    setOffset(0);
  }, [initialSearch]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setOffset(0);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const activeFilters = useMemo<AssetListParams>(() => {
    const params: AssetListParams = {
      limit: PAGE_SIZE,
      offset,
    };
    if (selectedTypeCode !== "all") params.type = selectedTypeCode;
    if (selectedStatus !== "all") {
      params.status = selectedStatus as AssetStatus;
    }
    if (conditionBucket === "poor") {
      params.min_condition = 1;
      params.max_condition = 2;
    } else if (conditionBucket === "fair") {
      params.min_condition = 3;
      params.max_condition = 3;
    } else if (conditionBucket === "good") {
      params.min_condition = 4;
      params.max_condition = 5;
    }
    if (debouncedSearch) params.search = debouncedSearch;
    return params;
  }, [
    offset,
    selectedTypeCode,
    selectedStatus,
    conditionBucket,
    debouncedSearch,
  ]);

  const loadAssets = useCallback(async () => {
    const reqId = ++listReqIdRef.current;
    setLoading(true);
    try {
      const res = await fetchAssetsList(activeFilters);
      if (reqId !== listReqIdRef.current) return;
      setItems(res.items);
      setTotal(res.total);
    } catch (error) {
      if (reqId !== listReqIdRef.current) return;
      onNotify(
        "error",
        error instanceof Error ? error.message : "Failed to load assets.",
      );
    } finally {
      if (reqId === listReqIdRef.current) {
        setLoading(false);
      }
    }
  }, [activeFilters, onNotify]);

  useEffect(() => {
    void loadAssets();
  }, [loadAssets, refreshKey]);

  const loadFocusedAsset = useCallback(
    async (assetId: string) => {
      const reqId = ++detailReqIdRef.current;
      setLoadingFocused(true);
      try {
        const detail = await fetchAssetDetail(assetId);
        if (reqId !== detailReqIdRef.current) return;
        setFocusedAsset(detail);
      } catch (error) {
        if (reqId !== detailReqIdRef.current) return;
        onNotify(
          "error",
          error instanceof Error
            ? error.message
            : "Could not load asset record.",
        );
      } finally {
        if (reqId === detailReqIdRef.current) {
          setLoadingFocused(false);
        }
      }
    },
    [onNotify],
  );

  useEffect(() => {
    if (!scopedAssetId) {
      setFocusedAsset(null);
      return;
    }
    void loadFocusedAsset(scopedAssetId);
  }, [scopedAssetId, refreshKey, loadFocusedAsset]);

  const handleResetFilters = () => {
    setSearchInput("");
    setDebouncedSearch("");
    setSelectedTypeCode("all");
    setSelectedStatus("all");
    setConditionBucket("all");
    setOffset(0);
  };

  const handleOpenEdit = async (assetId: string) => {
    try {
      const detail =
        focusedAsset?.id === assetId
          ? focusedAsset
          : await fetchAssetDetail(assetId);
      setEditingAsset(detail);
    } catch (error) {
      onNotify(
        "error",
        error instanceof Error
          ? error.message
          : "Failed to load asset for editing.",
      );
    }
  };

  const handleUpdateAssetSubmit = async (
    assetId: string,
    input: AssetUpdateInput,
  ) => {
    const updated = await updateAsset(assetId, input);
    if (focusedAsset?.id === assetId) {
      setFocusedAsset(updated);
    }
    await Promise.all([loadAssets(), onMutated()]);
    onNotify("success", `Updated asset ${updated.asset_tag}.`);
  };

  const handleExport = async (format: "geojson" | "csv") => {
    setExporting(format);
    try {
      const { limit: _limit, offset: _offset, ...exportFilters } = activeFilters;
      void _limit;
      void _offset;
      await downloadAssetsExport(format, exportFilters);
      onNotify("success", `Downloaded ${format.toUpperCase()} asset export.`);
    } catch (error) {
      onNotify(
        "error",
        error instanceof Error ? error.message : "Export failed.",
      );
    } finally {
      setExporting(null);
    }
  };

  const activeTypes = useMemo(
    () => assetTypes.filter((t) => t.is_active),
    [assetTypes],
  );

  const schemaKeys = new Set(
    focusedAsset?.asset_type.field_schema.map((f) => f.key) ?? [],
  );
  const extraAttributeEntries = focusedAsset
    ? Object.entries(focusedAsset.attributes).filter(([k]) => !schemaKeys.has(k))
    : [];

  const startRow = total === 0 ? 0 : offset + 1;
  const endRow = Math.min(offset + items.length, total);

  return (
    <div className="space-y-4">
      {(focusedAsset || loadingFocused) && (
        <section className="rounded-xl border border-sky-200 bg-white p-5 shadow-sm">
          {loadingFocused && !focusedAsset ? (
            <div className="text-sm text-slate-500">
              Loading selected asset record...
            </div>
          ) : focusedAsset ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded bg-slate-900 px-2 py-0.5 font-mono text-xs font-semibold text-white">
                      {focusedAsset.asset_tag}
                    </span>
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{
                          backgroundColor: focusedAsset.asset_type.color,
                        }}
                      />
                      {focusedAsset.asset_type.label}
                    </span>
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${ASSET_STATUS_BADGE[focusedAsset.status].className}`}
                    >
                      {ASSET_STATUS_BADGE[focusedAsset.status].label}
                    </span>
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${conditionBadgeClass(focusedAsset.condition_score)}`}
                    >
                      {focusedAsset.condition_score !== null
                        ? `Condition ${focusedAsset.condition_score}/5`
                        : "Uninspected"}
                    </span>
                  </div>
                  <h3 className="mt-1.5 text-base font-semibold text-slate-900">
                    {focusedAsset.name}
                  </h3>
                  <div className="mt-1 flex flex-wrap items-center gap-4 text-xs text-slate-500">
                    <span className="inline-flex items-center gap-1 font-mono">
                      <MapPin className="h-3.5 w-3.5" />
                      {focusedAsset.latitude.toFixed(5)},{" "}
                      {focusedAsset.longitude.toFixed(5)}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="h-3.5 w-3.5" />
                      Installed: {focusedAsset.install_date ?? "Not recorded"}
                    </span>
                    <span>
                      Updated: {formatDateTime(focusedAsset.updated_at)}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      onJumpToInspections(
                        {
                          id: focusedAsset.id,
                          label: `${focusedAsset.asset_tag} · ${focusedAsset.name}`,
                        },
                        canCreateInspections,
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <ClipboardCheck className="h-3.5 w-3.5 text-sky-600" />
                    {canCreateInspections
                      ? "Log Inspection"
                      : `Inspections (${focusedAsset.inspections.length})`}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onJumpToWorkOrders(
                        {
                          id: focusedAsset.id,
                          label: `${focusedAsset.asset_tag} · ${focusedAsset.name}`,
                        },
                        canManageWorkOrders,
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <Wrench className="h-3.5 w-3.5 text-amber-600" />
                    {canManageWorkOrders
                      ? "New Work Order"
                      : `Work Orders (${focusedAsset.work_orders.length})`}
                  </button>
                  <button
                    type="button"
                    onClick={() => onLocateOnMap(focusedAsset.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
                  >
                    <MapPin className="h-3.5 w-3.5" />
                    Locate on Map
                  </button>
                  {canWriteAssets && (
                    <button
                      type="button"
                      onClick={() => setEditingAsset(focusedAsset)}
                      className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100"
                      title="Edit asset"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onSelectScopedAsset(null)}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                    title="Dismiss focused asset"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {(focusedAsset.asset_type.field_schema.length > 0 ||
                extraAttributeEntries.length > 0) && (
                <div className="grid gap-2 rounded-lg border border-slate-200 bg-slate-50/70 p-3 sm:grid-cols-2 lg:grid-cols-4">
                  {focusedAsset.asset_type.field_schema.map((field) => {
                    const raw = focusedAsset.attributes[field.key];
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
                      <div key={field.key} className="text-xs">
                        <div className="text-slate-500">{field.label}</div>
                        <div className="font-medium text-slate-900">
                          {display}
                        </div>
                      </div>
                    );
                  })}
                  {extraAttributeEntries.map(([k, v]) => (
                    <div key={k} className="text-xs">
                      <div className="font-mono text-slate-500">{k}</div>
                      <div className="font-medium text-slate-900">
                        {v === null || v === undefined ? "—" : String(v)}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : null}
        </section>
      )}

      <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-6 py-5">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Assets Directory
            </h2>
            <p className="text-sm text-slate-600">
              Search municipal inventory, review condition ratings, and launch
              inspections, work orders, or map views.
            </p>
          </div>
          {canExportData && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={exporting !== null}
                onClick={() => void handleExport("csv")}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" />
                {exporting === "csv" ? "Exporting..." : "Export CSV"}
              </button>
              <button
                type="button"
                disabled={exporting !== null}
                onClick={() => void handleExport("geojson")}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" />
                {exporting === "geojson" ? "Exporting..." : "Export GeoJSON"}
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 bg-slate-50/60 px-6 py-3">
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search by asset tag or name..."
              className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pr-3 pl-9 text-sm focus:border-slate-900 focus:outline-none"
            />
          </div>

          <select
            value={selectedTypeCode}
            onChange={(e) => {
              setSelectedTypeCode(e.target.value);
              setOffset(0);
            }}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 focus:border-slate-900 focus:outline-none"
          >
            <option value="all">All Asset Types</option>
            {activeTypes.map((type) => (
              <option key={type.id} value={type.code}>
                {type.label}
              </option>
            ))}
          </select>

          <select
            value={selectedStatus}
            onChange={(e) => {
              setSelectedStatus(e.target.value);
              setOffset(0);
            }}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 focus:border-slate-900 focus:outline-none"
          >
            <option value="all">All Statuses</option>
            <option value="active">Active</option>
            <option value="needs_repair">Needs Repair</option>
            <option value="out_of_service">Out of Service</option>
            <option value="retired">Retired</option>
          </select>

          <select
            value={conditionBucket}
            onChange={(e) => {
              setConditionBucket(e.target.value as ConditionBucket);
              setOffset(0);
            }}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 focus:border-slate-900 focus:outline-none"
          >
            <option value="all">All Conditions</option>
            <option value="poor">Poor (1–2)</option>
            <option value="fair">Fair (3)</option>
            <option value="good">Good (4–5)</option>
          </select>

          <button
            type="button"
            onClick={handleResetFilters}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset
          </button>
        </div>

        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Loading assets...
          </div>
        ) : items.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No matching assets found in this department.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-semibold tracking-wide text-slate-500 uppercase">
                  <th className="px-6 py-3">Asset</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Condition</th>
                  <th className="px-4 py-3">Activity</th>
                  <th className="px-6 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((asset) => {
                  const isFocused = scopedAssetId === asset.id;
                  const label = `${asset.asset_tag} · ${asset.name}`;
                  return (
                    <tr
                      key={asset.id}
                      className={
                        isFocused ? "bg-sky-50/60" : "hover:bg-slate-50/70"
                      }
                    >
                      <td className="px-6 py-3.5">
                        <button
                          type="button"
                          onClick={() => onSelectScopedAsset(asset.id, label)}
                          className="group text-left"
                        >
                          <div className="font-mono text-xs font-semibold text-sky-700 group-hover:underline">
                            {asset.asset_tag}
                          </div>
                          <div className="font-medium text-slate-900">
                            {asset.name}
                          </div>
                        </button>
                      </td>
                      <td className="px-4 py-3.5">
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-xs font-medium text-slate-700">
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{ backgroundColor: asset.asset_type_color }}
                          />
                          {asset.asset_type_label}
                        </span>
                      </td>
                      <td className="px-4 py-3.5">
                        <span
                          className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium ${ASSET_STATUS_BADGE[asset.status].className}`}
                        >
                          {ASSET_STATUS_BADGE[asset.status].label}
                        </span>
                      </td>
                      <td className="px-4 py-3.5">
                        <span
                          className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium ${conditionBadgeClass(asset.condition_score)}`}
                        >
                          {asset.condition_score !== null
                            ? `${asset.condition_score} / 5`
                            : "Uninspected"}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-600">
                        <div>{asset.inspection_count} insp.</div>
                        <div
                          className={
                            asset.open_work_order_count > 0
                              ? "font-semibold text-amber-700"
                              : "text-slate-400"
                          }
                        >
                          {asset.open_work_order_count} active WO
                        </div>
                      </td>
                      <td className="px-6 py-3.5">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              onJumpToInspections(
                                { id: asset.id, label },
                                false,
                              )
                            }
                            title="View or log inspections for this asset"
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                          >
                            <ClipboardCheck className="h-3.5 w-3.5 text-sky-600" />
                            Insp.
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onJumpToWorkOrders({ id: asset.id, label }, false)
                            }
                            title="View or manage work orders for this asset"
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                          >
                            <Wrench className="h-3.5 w-3.5 text-amber-600" />
                            WOs
                          </button>
                          {canWriteAssets && (
                            <button
                              type="button"
                              onClick={() => void handleOpenEdit(asset.id)}
                              title="Edit asset"
                              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onLocateOnMap(asset.id)}
                            title="Locate asset on Map View"
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                          >
                            <MapPin className="h-3.5 w-3.5" />
                            Map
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

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-6 py-3 text-xs text-slate-600">
          <div>
            Showing <span className="font-semibold">{startRow}</span>–
            <span className="font-semibold">{endRow}</span> of{" "}
            <span className="font-semibold">{total}</span> assets
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={offset === 0 || loading}
              onClick={() => setOffset((prev) => Math.max(0, prev - PAGE_SIZE))}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Prev
            </button>
            <button
              type="button"
              disabled={offset + PAGE_SIZE >= total || loading}
              onClick={() => setOffset((prev) => prev + PAGE_SIZE)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              Next
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </section>

      <AssetFormModal
        isOpen={editingAsset !== null}
        mode="edit"
        assetTypes={assetTypes}
        initialAsset={editingAsset}
        onClose={() => setEditingAsset(null)}
        onCreate={async () => {}}
        onUpdate={handleUpdateAssetSubmit}
      />
    </div>
  );
}
