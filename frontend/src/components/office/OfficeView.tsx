import { useCallback, useEffect, useRef, useState } from "react";
import {
  CalendarClock,
  ClipboardCheck,
  Layers,
  Map as MapIcon,
  RotateCcw,
  Wrench,
} from "lucide-react";
import {
  fetchAssetsList,
  fetchMetricsSummary,
  fetchResultCodes,
  runDueSchedules,
} from "../../api/gis";
import type { AssetType, AuthUser } from "../../types/admin";
import type {
  AssetSummary,
  InspectionResultCode,
  MetricsSummary,
  OfficeNavigationTarget,
  OfficeSection,
} from "../../types/gis";
import { OfficeAssetsPanel } from "./OfficeAssetsPanel";
import { OfficeInspectionsPanel } from "./OfficeInspectionsPanel";
import { OfficeWorkOrdersPanel } from "./OfficeWorkOrdersPanel";

interface OfficeViewProps {
  assetTypes: AssetType[];
  currentUser: AuthUser;
  navigationTarget?: OfficeNavigationTarget | null;
  onLocateOnMap: (assetId: string) => void;
  onSwitchToMap: () => void;
  onNotify: (kind: "success" | "error", text: string) => void;
  onRefreshAssetTypes: () => Promise<void>;
}

export function OfficeView({
  assetTypes,
  currentUser,
  navigationTarget = null,
  onLocateOnMap,
  onSwitchToMap,
  onNotify,
  onRefreshAssetTypes,
}: OfficeViewProps) {
  const canRunSchedules =
    currentUser.permissions.includes("asset_types:manage") ||
    currentUser.permissions.includes("inspections:create") ||
    currentUser.permissions.includes("work_orders:manage");

  const [activeSection, setActiveSection] = useState<OfficeSection>("assets");
  const [scopedAssetId, setScopedAssetId] = useState<string | null>(null);
  const [scopedAssetLabel, setScopedAssetLabel] = useState<string | null>(null);
  const [prefillInspectionId, setPrefillInspectionId] = useState<string | null>(
    null,
  );
  const [autoOpenInspectionNonce, setAutoOpenInspectionNonce] = useState(0);
  const [autoOpenWoNonce, setAutoOpenWoNonce] = useState(0);
  const [overdueQuickFilterNonce, setOverdueQuickFilterNonce] = useState(0);

  const [metrics, setMetrics] = useState<MetricsSummary | null>(null);
  const [assetOptions, setAssetOptions] = useState<AssetSummary[]>([]);
  const [resultCodes, setResultCodes] = useState<InspectionResultCode[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [runningSchedules, setRunningSchedules] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  const didAutoRunDueRef = useRef(false);

  const loadSummaryAndOptions = useCallback(async () => {
    const [summaryRes, assetsRes, codesRes] = await Promise.allSettled([
      fetchMetricsSummary(),
      fetchAssetsList({ limit: 500 }),
      fetchResultCodes(false),
    ]);
    if (summaryRes.status === "fulfilled") {
      setMetrics(summaryRes.value);
    }
    if (assetsRes.status === "fulfilled") {
      setAssetOptions(assetsRes.value.items);
    }
    if (codesRes.status === "fulfilled") {
      setResultCodes(codesRes.value);
    }
  }, []);

  useEffect(() => {
    void loadSummaryAndOptions();
  }, [loadSummaryAndOptions]);

  // Evaluate due recurring schedules once on Office View mount (no polling loops)
  useEffect(() => {
    if (!canRunSchedules || didAutoRunDueRef.current) return;
    didAutoRunDueRef.current = true;

    void (async () => {
      try {
        const summary = await runDueSchedules();
        const createdTotal =
          summary.inspections_created + summary.work_orders_created;
        if (createdTotal > 0) {
          await loadSummaryAndOptions();
          setRefreshKey((prev) => prev + 1);
          onNotify(
            "success",
            `Auto-scheduled ${summary.inspections_created} inspection(s) and ${summary.work_orders_created} work order(s) from due maintenance schedules.`,
          );
        }
      } catch {
        // Non-blocking if migration 06_automation.sql hasn't been applied yet
      }
    })();
  }, [canRunSchedules, loadSummaryAndOptions, onNotify]);

  // React to deep-link navigation from Map View
  useEffect(() => {
    if (!navigationTarget) return;
    setActiveSection(navigationTarget.section);
    setScopedAssetId(navigationTarget.assetId ?? null);
    setScopedAssetLabel(navigationTarget.assetLabel ?? null);
    setPrefillInspectionId(navigationTarget.inspectionId ?? null);
    if (navigationTarget.action === "log-inspection") {
      setAutoOpenInspectionNonce(navigationTarget.nonce);
    } else if (navigationTarget.action === "create-work-order") {
      setAutoOpenWoNonce(navigationTarget.nonce);
    }
  }, [navigationTarget]);

  const handleMutated = useCallback(async () => {
    await Promise.all([loadSummaryAndOptions(), onRefreshAssetTypes()]);
  }, [loadSummaryAndOptions, onRefreshAssetTypes]);

  const handleManualRefresh = async () => {
    setRefreshing(true);
    try {
      await handleMutated();
      setRefreshKey((prev) => prev + 1);
      onNotify("success", "Refreshed office operations data.");
    } finally {
      setRefreshing(false);
    }
  };

  const handleRunDueNow = async () => {
    setRunningSchedules(true);
    try {
      const summary = await runDueSchedules();
      await loadSummaryAndOptions();
      setRefreshKey((prev) => prev + 1);
      if (summary.schedules_processed === 0) {
        onNotify("success", "No active schedules are currently due.");
      } else {
        onNotify(
          "success",
          `Ran ${summary.schedules_processed} due schedule(s): created ${summary.inspections_created} inspection(s) and ${summary.work_orders_created} work order(s).`,
        );
      }
    } catch (error) {
      onNotify(
        "error",
        error instanceof Error
          ? error.message
          : "Failed to run due schedules.",
      );
    } finally {
      setRunningSchedules(false);
    }
  };

  const handleClearScopedAsset = () => {
    setScopedAssetId(null);
    setScopedAssetLabel(null);
    setPrefillInspectionId(null);
  };

  const activeWorkOrdersCount = metrics
    ? metrics.work_orders.open + metrics.work_orders.in_progress
    : null;

  const navItems: Array<{
    id: OfficeSection;
    label: string;
    description: string;
    badge?: number | null;
    icon: typeof Layers;
  }> = [
    {
      id: "assets",
      label: "Assets Directory",
      description: "Search inventory & attributes",
      badge: metrics ? metrics.total_assets : null,
      icon: Layers,
    },
    {
      id: "inspections",
      label: "Inspections",
      description: "Scheduled & completed checks",
      badge: null,
      icon: ClipboardCheck,
    },
    {
      id: "work-orders",
      label: "Work Orders",
      description: "Complete & manage repairs",
      badge: activeWorkOrdersCount,
      icon: Wrench,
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
                      setActiveSection("work-orders");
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

      {/* Main Office Console Layout */}
      <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        <div className="grid gap-6 lg:grid-cols-[256px_1fr]">
          <aside>
            <div className="ui-card overflow-hidden">
              <div className="p-2">
                <div className="px-3 py-2 text-[11px] font-semibold tracking-wider text-[var(--ui-ink-muted)] uppercase">
                  Office Operations
                </div>
                <nav aria-label="Office sections" className="space-y-0.5">
                  {navItems.map((item) => {
                    const Icon = item.icon;
                    const isActive = activeSection === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setActiveSection(item.id)}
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
                  onClick={onSwitchToMap}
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
                  {refreshing ? "Refreshing..." : "Refresh Office Data"}
                </button>
              </div>
            </div>
          </aside>

          <main className="min-w-0">
            {activeSection === "assets" && (
              <OfficeAssetsPanel
                assetTypes={assetTypes}
                currentUser={currentUser}
                scopedAssetId={scopedAssetId}
                refreshKey={refreshKey}
                onSelectScopedAsset={(id, label) => {
                  setScopedAssetId(id);
                  setScopedAssetLabel(label ?? null);
                }}
                onLocateOnMap={onLocateOnMap}
                onJumpToInspections={(asset, openForm) => {
                  setScopedAssetId(asset.id);
                  setScopedAssetLabel(asset.label);
                  setActiveSection("inspections");
                  if (openForm) {
                    setAutoOpenInspectionNonce((n) => n + 1);
                  }
                }}
                onJumpToWorkOrders={(asset, openForm) => {
                  setScopedAssetId(asset.id);
                  setScopedAssetLabel(asset.label);
                  setPrefillInspectionId(null);
                  setActiveSection("work-orders");
                  if (openForm) {
                    setAutoOpenWoNonce((n) => n + 1);
                  }
                }}
                onMutated={handleMutated}
                onNotify={onNotify}
              />
            )}

            {activeSection === "inspections" && (
              <OfficeInspectionsPanel
                currentUser={currentUser}
                assetOptions={assetOptions}
                resultCodes={resultCodes}
                scopedAssetId={scopedAssetId}
                scopedAssetLabel={scopedAssetLabel}
                autoOpenFormNonce={autoOpenInspectionNonce}
                refreshKey={refreshKey}
                onClearScopedAsset={handleClearScopedAsset}
                onLocateOnMap={onLocateOnMap}
                onCreateFollowUpWorkOrder={(asset, inspectionId) => {
                  setScopedAssetId(asset.id);
                  setScopedAssetLabel(asset.label);
                  setPrefillInspectionId(inspectionId);
                  setActiveSection("work-orders");
                  setAutoOpenWoNonce((n) => n + 1);
                }}
                onMutated={handleMutated}
                onNotify={onNotify}
              />
            )}

            {activeSection === "work-orders" && (
              <OfficeWorkOrdersPanel
                currentUser={currentUser}
                assetOptions={assetOptions}
                scopedAssetId={scopedAssetId}
                scopedAssetLabel={scopedAssetLabel}
                prefillInspectionId={prefillInspectionId}
                autoOpenCreateNonce={autoOpenWoNonce}
                overdueQuickFilterNonce={overdueQuickFilterNonce}
                refreshKey={refreshKey}
                onClearScopedAsset={handleClearScopedAsset}
                onLocateOnMap={onLocateOnMap}
                onMutated={handleMutated}
                onNotify={onNotify}
              />
            )}
          </main>
        </div>
      </div>
    </div>
  );
}
