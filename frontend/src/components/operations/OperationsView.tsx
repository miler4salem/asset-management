import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CalendarClock,
  ClipboardCheck,
  Layers,
  Map as MapIcon,
  RotateCcw,
  Wrench,
} from "lucide-react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { fetchAssetTypes } from "../../api/admin";
import { createSavedSearch, fetchSavedSearches } from "../../api/dashboard";
import {
  fetchMetricsSummary,
  fetchResultCodes,
  runDueSchedules,
} from "../../api/gis";
import { useAuthDomain } from "../../contexts/AuthDomainContext";
import type { SavedSearchFilterConfig, SavedSearchInput } from "../../types/dashboard";
import type {
  InspectionStatus,
  OperationsSection,
  WorkOrderPriority,
  WorkOrderStatus,
} from "../../types/gis";
import { FilterChipsBar, type FilterChip } from "../dashboard/FilterChipsBar";
import { SaveSearchModal } from "../dashboard/SaveSearchModal";
import { OperationsAssetsPanel } from "./OperationsAssetsPanel";
import { OperationsInspectionsPanel } from "./OperationsInspectionsPanel";
import { OperationsWorkOrdersPanel } from "./OperationsWorkOrdersPanel";

export function OperationsView() {
  const { authUser, activeDomainId, activeDomain, notify } = useAuthDomain();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  const canRunSchedules =
    authUser !== null &&
    (authUser.permissions.includes("asset_types:manage") ||
      authUser.permissions.includes("inspections:create") ||
      authUser.permissions.includes("work_orders:manage"));

  const canPublishShared =
    authUser !== null &&
    (authUser.roles.some((r) => r.code === "ADMIN") ||
      authUser.permissions.includes("asset_types:manage"));

  const tabParam = searchParams.get("tab");
  const activeSection: OperationsSection =
    tabParam === "assets" || tabParam === "inspections" || tabParam === "work-orders"
      ? tabParam
      : "work-orders";

  const savedSearchId = searchParams.get("savedSearchId");
  const statusParam = searchParams.get("status");
  const statusesParam = searchParams.get("statuses");
  const priorityParam = searchParams.get("priority");
  const prioritiesParam = searchParams.get("priorities");
  const overdueParam = searchParams.get("overdue") === "true";
  const assignedToParam = searchParams.get("assigned_to") ?? "";
  const searchParam = searchParams.get("search") ?? "";
  const assetIdParam = searchParams.get("assetId");
  const actionParam = searchParams.get("action");

  const [scopedAssetId, setScopedAssetId] = useState<string | null>(
    assetIdParam,
  );
  const [scopedAssetLabel, setScopedAssetLabel] = useState<string | null>(null);
  const [prefillInspectionId, setPrefillInspectionId] = useState<string | null>(
    null,
  );
  const [autoOpenInspectionNonce, setAutoOpenInspectionNonce] = useState(0);
  const [autoOpenWoNonce, setAutoOpenWoNonce] = useState(0);
  const [overdueQuickFilterNonce, setOverdueQuickFilterNonce] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [runningSchedules, setRunningSchedules] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [liveFilterConfig, setLiveFilterConfig] =
    useState<SavedSearchFilterConfig>({});

  const lastActionKeyRef = useRef<string | null>(null);

  useEffect(() => {
    setScopedAssetId(assetIdParam);
  }, [assetIdParam]);

  useEffect(() => {
    if (!actionParam) return;
    const key = `${tabParam}:${actionParam}:${assetIdParam ?? ""}`;
    if (lastActionKeyRef.current === key) return;
    lastActionKeyRef.current = key;
    if (actionParam === "log-inspection" || (actionParam === "new" && activeSection === "inspections")) {
      setAutoOpenInspectionNonce((n) => n + 1);
    } else if (actionParam === "create-work-order" || (actionParam === "new" && activeSection === "work-orders")) {
      setAutoOpenWoNonce((n) => n + 1);
    }
  }, [actionParam, tabParam, assetIdParam, activeSection]);

  const { data: assetTypes = [] } = useQuery({
    queryKey: ["asset-types", activeDomainId],
    queryFn: fetchAssetTypes,
    enabled: Boolean(authUser),
  });

  const { data: metrics = null } = useQuery({
    queryKey: ["metrics", "summary", activeDomainId],
    queryFn: fetchMetricsSummary,
    enabled: Boolean(authUser),
  });

  const { data: resultCodes = [] } = useQuery({
    queryKey: ["result-codes", activeDomainId],
    queryFn: () => fetchResultCodes(false),
    enabled: Boolean(authUser),
  });

  const { data: savedSearches = [] } = useQuery({
    queryKey: ["saved-searches", "operations", activeDomainId],
    queryFn: () => fetchSavedSearches("operations"),
    enabled: Boolean(authUser),
  });

  const activeSavedSearch = useMemo(
    () => savedSearches.find((s) => s.id === savedSearchId) ?? null,
    [savedSearches, savedSearchId],
  );

  const handleMutated = useCallback(async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["metrics", "summary"] }),
      qc.invalidateQueries({ queryKey: ["asset-types"] }),
      qc.invalidateQueries({ queryKey: ["dashboard", "operations"] }),
    ]);
  }, [qc]);

  const handleManualRefresh = async () => {
    setRefreshing(true);
    try {
      await handleMutated();
      setRefreshKey((prev) => prev + 1);
      notify("success", "Refreshed operations data.");
    } finally {
      setRefreshing(false);
    }
  };

  const handleRunDueNow = async () => {
    setRunningSchedules(true);
    try {
      const summary = await runDueSchedules();
      await handleMutated();
      setRefreshKey((prev) => prev + 1);
      if (summary.schedules_processed === 0) {
        notify("success", "No active schedules are currently due.");
      } else {
        notify(
          "success",
          `Ran ${summary.schedules_processed} due schedule(s): created ${summary.inspections_created} inspection(s) and ${summary.work_orders_created} work order(s).`,
        );
      }
    } catch (error) {
      notify(
        "error",
        error instanceof Error
          ? error.message
          : "Failed to run due schedules.",
      );
    } finally {
      setRunningSchedules(false);
    }
  };

  const setTab = (section: OperationsSection) => {
    const next = new URLSearchParams();
    next.set("tab", section);
    if (scopedAssetId) next.set("assetId", scopedAssetId);
    setSearchParams(next);
  };

  const clearUrlFilters = useCallback(() => {
    const next = new URLSearchParams();
    next.set("tab", activeSection);
    setSearchParams(next);
  }, [activeSection, setSearchParams]);

  const removeUrlParam = (key: string) => {
    const next = new URLSearchParams(searchParams);
    next.delete(key);
    setSearchParams(next);
  };

  const chips = useMemo<FilterChip[]>(() => {
    const list: FilterChip[] = [];
    if (activeSavedSearch) {
      list.push({
        key: "savedSearchId",
        label: `Queue: ${activeSavedSearch.name}`,
        onRemove: () => removeUrlParam("savedSearchId"),
      });
    }
    if (statusParam) {
      list.push({
        key: "status",
        label: `Status: ${statusParam}`,
        onRemove: () => removeUrlParam("status"),
      });
    }
    if (statusesParam) {
      list.push({
        key: "statuses",
        label: `Statuses: ${statusesParam}`,
        onRemove: () => removeUrlParam("statuses"),
      });
    }
    if (priorityParam) {
      list.push({
        key: "priority",
        label: `Priority: ${priorityParam}`,
        onRemove: () => removeUrlParam("priority"),
      });
    }
    if (overdueParam) {
      list.push({
        key: "overdue",
        label: "Overdue Only",
        onRemove: () => removeUrlParam("overdue"),
      });
    }
    if (assignedToParam) {
      list.push({
        key: "assigned_to",
        label:
          assignedToParam === "me"
            ? "Assigned to Me"
            : `Assigned: ${assignedToParam}`,
        onRemove: () => removeUrlParam("assigned_to"),
      });
    }
    if (searchParam) {
      list.push({
        key: "search",
        label: `Search: "${searchParam}"`,
        onRemove: () => removeUrlParam("search"),
      });
    }
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    activeSavedSearch,
    statusParam,
    statusesParam,
    priorityParam,
    overdueParam,
    assignedToParam,
    searchParam,
    searchParams,
  ]);

  const handleSaveQueue = async (input: SavedSearchInput) => {
    await createSavedSearch(input);
    await qc.invalidateQueries({ queryKey: ["dashboard", "operations"] });
    await qc.invalidateQueries({ queryKey: ["saved-searches", "operations"] });
    notify("success", `Saved queue "${input.name}".`);
  };

  if (!authUser) return null;

  const activeWorkOrdersCount = metrics
    ? metrics.work_orders.open + metrics.work_orders.in_progress
    : null;

  const navItems: Array<{
    id: OperationsSection;
    label: string;
    description: string;
    badge?: number | null;
    icon: typeof Layers;
  }> = [
    {
      id: "work-orders",
      label: "Work Orders",
      description: "Asset & general tasks",
      badge: activeWorkOrdersCount,
      icon: Wrench,
    },
    {
      id: "inspections",
      label: "Inspections",
      description: "Scheduled & completed",
      badge: null,
      icon: ClipboardCheck,
    },
    {
      id: "assets",
      label: "Assets Directory",
      description: "Search inventory",
      badge: metrics ? metrics.total_assets : null,
      icon: Layers,
    },
  ];

  return (
    <div>
      {/* Flat KPI Summary Bar */}
      <div className="border-b border-[var(--ui-border)] bg-[var(--ui-surface)] px-4 py-2.5 sm:px-6">
        <div className="mx-auto max-w-7xl">
          <div className="grid grid-cols-2 divide-y divide-[var(--ui-border)] sm:grid-cols-5 sm:divide-x sm:divide-y-0">
            <div className="px-3 py-1 first:pl-0">
              <div className="text-[11px] font-medium text-[var(--ui-ink-muted)]">
                Total Assets
              </div>
              <div className="text-sm font-semibold text-[var(--ui-ink)] tabular-nums">
                {metrics ? metrics.total_assets : "—"}
              </div>
            </div>

            <div className="px-3 py-1">
              <div className="text-[11px] font-medium text-[var(--ui-ink-muted)]">
                Needs Attention
              </div>
              <div className="text-sm font-semibold text-[var(--ui-danger)] tabular-nums">
                {metrics ? metrics.assets_needing_attention : "—"}
              </div>
            </div>

            <div className="px-3 py-1">
              <div className="text-[11px] font-medium text-[var(--ui-ink-muted)]">
                Avg Condition
              </div>
              <div className="text-sm font-semibold text-[var(--ui-ink)] tabular-nums">
                {metrics?.average_condition_score !== null &&
                metrics?.average_condition_score !== undefined
                  ? `${metrics.average_condition_score.toFixed(2)} / 5`
                  : "—"}
              </div>
            </div>

            <div className="px-3 py-1">
              <div className="text-[11px] font-medium text-[var(--ui-ink-muted)]">
                Active Work Orders
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-sm font-semibold text-[var(--ui-ink)] tabular-nums">
                <span>{activeWorkOrdersCount ?? "—"}</span>
                {metrics && metrics.work_orders.overdue > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setTab("work-orders");
                      setOverdueQuickFilterNonce((n) => n + 1);
                    }}
                    title="Filter work orders to overdue items"
                    className="ui-badge-danger rounded px-1.5 py-0.5 text-[10px] font-semibold"
                  >
                    {metrics.work_orders.overdue} overdue
                  </button>
                )}
              </div>
            </div>

            <div className="px-3 py-1">
              <div className="text-[11px] font-medium text-[var(--ui-ink-muted)]">
                Open Est. Cost
              </div>
              <div className="text-sm font-semibold text-[var(--ui-ink)] tabular-nums">
                {metrics
                  ? `$${metrics.work_orders.total_open_estimated_cost.toLocaleString()}`
                  : "—"}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Main Operations Console Layout */}
      <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        <div className="grid gap-6 lg:grid-cols-[256px_1fr]">
          <aside>
            <div className="ui-card overflow-hidden">
              <div className="p-2">
                <div className="px-3 py-2 text-[11px] font-semibold tracking-wider text-[var(--ui-ink-muted)] uppercase">
                  {activeDomain?.name ?? "Operations"}
                </div>
                <nav aria-label="Operations sections" className="space-y-0.5">
                  {navItems.map((item) => {
                    const Icon = item.icon;
                    const isActive = activeSection === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setTab(item.id)}
                        className={`flex w-full items-center justify-between rounded-md px-3 py-2 text-left transition ${
                          isActive
                            ? "bg-[var(--ui-accent)] text-white"
                            : "text-[var(--ui-ink-secondary)] hover:bg-[var(--ui-surface-hover)] hover:text-[var(--ui-ink)]"
                        }`}
                      >
                        <div className="flex items-center gap-2.5">
                          <Icon
                            className={`h-4 w-4 shrink-0 ${
                              isActive
                                ? "text-white"
                                : "text-[var(--ui-ink-muted)]"
                            }`}
                          />
                          <div>
                            <div className="text-sm font-medium">
                              {item.label}
                            </div>
                            <div
                              className={`text-xs ${
                                isActive
                                  ? "text-white/80"
                                  : "text-[var(--ui-ink-muted)]"
                              }`}
                            >
                              {item.description}
                            </div>
                          </div>
                        </div>
                        {item.badge !== null && item.badge !== undefined && (
                          <span
                            className={`rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums ${
                              isActive
                                ? "bg-white/20 text-white"
                                : "bg-[var(--ui-surface-sunken)] text-[var(--ui-ink-secondary)]"
                            }`}
                          >
                            {item.badge}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </nav>
              </div>

              <div className="space-y-2 border-t border-[var(--ui-border)] p-3">
                <button
                  type="button"
                  onClick={() => navigate("/map")}
                  className="ui-btn-primary w-full px-3 py-1.5 text-xs"
                >
                  <MapIcon className="h-3.5 w-3.5" />
                  Open Map View
                </button>
                {canRunSchedules && (
                  <button
                    type="button"
                    disabled={runningSchedules}
                    onClick={() => void handleRunDueNow()}
                    className="ui-btn-secondary w-full px-3 py-1.5 text-xs"
                  >
                    <CalendarClock className="h-3.5 w-3.5 text-[var(--ui-accent-text)]" />
                    {runningSchedules
                      ? "Running Schedules..."
                      : "Run Due Schedules"}
                  </button>
                )}
                <button
                  type="button"
                  disabled={refreshing}
                  onClick={() => void handleManualRefresh()}
                  className="ui-btn-secondary w-full px-3 py-1.5 text-xs"
                >
                  <RotateCcw
                    className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
                  />
                  {refreshing ? "Refreshing..." : "Refresh Data"}
                </button>
              </div>
            </div>
          </aside>

          <main className="min-w-0">
            <FilterChipsBar
              dashboardLabel="Operations Dashboard"
              onBackToDashboard={() => navigate("/operations")}
              chips={chips}
              onClearAll={clearUrlFilters}
              onSaveSearch={
                activeSection === "work-orders" ||
                activeSection === "inspections"
                  ? () => setSaveModalOpen(true)
                  : undefined
              }
            />

            {activeSection === "assets" && (
              <OperationsAssetsPanel
                assetTypes={assetTypes}
                currentUser={authUser}
                scopedAssetId={scopedAssetId}
                initialSearch={searchParam}
                refreshKey={refreshKey}
                onSelectScopedAsset={(id, label) => {
                  setScopedAssetId(id);
                  setScopedAssetLabel(label ?? null);
                }}
                onLocateOnMap={(assetId) =>
                  navigate(`/map?assetId=${assetId}`)
                }
                onJumpToInspections={(asset, openForm) => {
                  setScopedAssetId(asset.id);
                  setScopedAssetLabel(asset.label);
                  setTab("inspections");
                  if (openForm) {
                    setAutoOpenInspectionNonce((n) => n + 1);
                  }
                }}
                onJumpToWorkOrders={(asset, openForm) => {
                  setScopedAssetId(asset.id);
                  setScopedAssetLabel(asset.label);
                  setPrefillInspectionId(null);
                  setTab("work-orders");
                  if (openForm) {
                    setAutoOpenWoNonce((n) => n + 1);
                  }
                }}
                onMutated={handleMutated}
                onNotify={notify}
              />
            )}

            {activeSection === "inspections" && (
              <OperationsInspectionsPanel
                currentUser={authUser}
                activeDomainId={activeDomainId}
                resultCodes={resultCodes}
                scopedAssetId={scopedAssetId}
                scopedAssetLabel={scopedAssetLabel}
                savedSearchId={savedSearchId}
                initialStatus={
                  (statusParam as InspectionStatus | null) ?? "all"
                }
                initialStatuses={statusesParam}
                initialOverdue={overdueParam}
                initialAssignedTo={assignedToParam}
                initialSearch={searchParam}
                autoOpenFormNonce={autoOpenInspectionNonce}
                refreshKey={refreshKey}
                onClearScopedAsset={() => {
                  setScopedAssetId(null);
                  setScopedAssetLabel(null);
                  removeUrlParam("assetId");
                }}
                onResetAllFilters={clearUrlFilters}
                onFilterStateChange={setLiveFilterConfig}
                onLocateOnMap={(assetId) =>
                  navigate(`/map?assetId=${assetId}`)
                }
                onCreateFollowUpWorkOrder={(asset, inspectionId) => {
                  setScopedAssetId(asset.id);
                  setScopedAssetLabel(asset.label);
                  setPrefillInspectionId(inspectionId);
                  setTab("work-orders");
                  setAutoOpenWoNonce((n) => n + 1);
                }}
                onMutated={handleMutated}
                onNotify={notify}
              />
            )}

            {activeSection === "work-orders" && (
              <OperationsWorkOrdersPanel
                currentUser={authUser}
                activeDomainId={activeDomainId}
                scopedAssetId={scopedAssetId}
                scopedAssetLabel={scopedAssetLabel}
                prefillInspectionId={prefillInspectionId}
                savedSearchId={savedSearchId}
                initialStatus={
                  (statusParam as WorkOrderStatus | null) ?? "all"
                }
                initialStatuses={statusesParam}
                initialPriority={
                  (priorityParam as WorkOrderPriority | null) ?? "all"
                }
                initialPriorities={prioritiesParam}
                initialOverdue={overdueParam}
                initialAssignedTo={assignedToParam}
                initialSearch={searchParam}
                autoOpenCreateNonce={autoOpenWoNonce}
                overdueQuickFilterNonce={overdueQuickFilterNonce}
                refreshKey={refreshKey}
                onClearScopedAsset={() => {
                  setScopedAssetId(null);
                  setScopedAssetLabel(null);
                  removeUrlParam("assetId");
                }}
                onResetAllFilters={clearUrlFilters}
                onFilterStateChange={setLiveFilterConfig}
                onLocateOnMap={(assetId) =>
                  navigate(`/map?assetId=${assetId}`)
                }
                onMutated={handleMutated}
                onNotify={notify}
              />
            )}
          </main>
        </div>
      </div>

      <SaveSearchModal
        open={saveModalOpen}
        module="operations"
        entityType={
          activeSection === "inspections" ? "inspections" : "work_orders"
        }
        filterConfig={liveFilterConfig}
        canPublishShared={canPublishShared}
        onClose={() => setSaveModalOpen(false)}
        onSave={handleSaveQueue}
      />
    </div>
  );
}
