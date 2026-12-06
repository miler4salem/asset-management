import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  MapPin,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  UserCheck,
  Wrench,
  X,
} from "lucide-react";
import { fetchUsersLookup } from "../../api/dashboard";
import {
  createWorkOrder,
  deleteWorkOrder,
  fetchAssetInspections,
  fetchAssetsLookup,
  fetchWorkOrders,
  updateWorkOrder,
} from "../../api/gis";
import type { AuthUser } from "../../types/admin";
import type { SavedSearchFilterConfig } from "../../types/dashboard";
import type {
  Inspection,
  WorkOrder,
  WorkOrderListParams,
  WorkOrderPriority,
  WorkOrderStatus,
} from "../../types/gis";
import {
  WO_PRIORITY_BADGE,
  WO_STATUS_BADGE,
  formatDateTime,
} from "../../utils/format";

const PAGE_SIZE = 20;

const STATUS_TABS: Array<{ id: "all" | WorkOrderStatus; label: string }> = [
  { id: "all", label: "All" },
  { id: "open", label: "Open" },
  { id: "in_progress", label: "In Progress" },
  { id: "completed", label: "Completed" },
  { id: "cancelled", label: "Cancelled" },
];

interface OperationsWorkOrdersPanelProps {
  currentUser: AuthUser;
  activeDomainId: string | null;
  scopedAssetId: string | null;
  scopedAssetLabel: string | null;
  prefillInspectionId: string | null;
  savedSearchId?: string | null;
  initialStatus?: "all" | WorkOrderStatus;
  initialStatuses?: string | null;
  initialPriority?: "all" | WorkOrderPriority;
  initialPriorities?: string | null;
  initialOverdue?: boolean;
  initialAssignedTo?: string;
  initialSearch?: string;
  autoOpenCreateNonce: number;
  overdueQuickFilterNonce: number;
  refreshKey: number;
  onClearScopedAsset: () => void;
  onResetAllFilters?: () => void;
  onFilterStateChange?: (cfg: SavedSearchFilterConfig) => void;
  onLocateOnMap: (assetId: string) => void;
  onMutated: () => Promise<void>;
  onNotify: (kind: "success" | "error", text: string) => void;
}

export function OperationsWorkOrdersPanel({
  currentUser,
  activeDomainId,
  scopedAssetId,
  scopedAssetLabel,
  prefillInspectionId,
  savedSearchId = null,
  initialStatus = "all",
  initialStatuses = null,
  initialPriority = "all",
  initialPriorities = null,
  initialOverdue = false,
  initialAssignedTo = "",
  initialSearch = "",
  autoOpenCreateNonce,
  overdueQuickFilterNonce,
  refreshKey,
  onClearScopedAsset,
  onResetAllFilters,
  onFilterStateChange,
  onLocateOnMap,
  onMutated,
  onNotify,
}: OperationsWorkOrdersPanelProps) {
  const canManageWorkOrders =
    currentUser.permissions.includes("work_orders:manage");

  const [searchInput, setSearchInput] = useState(initialSearch);
  const [debouncedSearch, setDebouncedSearch] = useState(initialSearch.trim());
  const [statusFilter, setStatusFilter] = useState<"all" | WorkOrderStatus>(
    initialStatus,
  );
  const [statusesParam, setStatusesParam] = useState<string | null>(
    initialStatuses,
  );
  const [priorityFilter, setPriorityFilter] = useState<
    "all" | WorkOrderPriority
  >(initialPriority);
  const [prioritiesParam, setPrioritiesParam] = useState<string | null>(
    initialPriorities,
  );
  const [overdueOnly, setOverdueOnly] = useState(initialOverdue);
  const [assignedToFilter, setAssignedToFilter] = useState(initialAssignedTo);
  const [offset, setOffset] = useState(0);

  const [items, setItems] = useState<WorkOrder[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingWo, setEditingWo] = useState<WorkOrder | null>(null);
  const [assetSearchFilter, setAssetSearchFilter] = useState("");
  const [formAssetId, setFormAssetId] = useState("");
  const [formInspectionId, setFormInspectionId] = useState("");
  const [formAssignedUserId, setFormAssignedUserId] = useState("");
  const [siteAddress, setSiteAddress] = useState("");
  const [assetInspections, setAssetInspections] = useState<Inspection[]>([]);
  const [loadingAssetInspections, setLoadingAssetInspections] = useState(false);
  const [title, setTitle] = useState("");
  const [priority, setPriority] = useState<WorkOrderPriority>("medium");
  const [formStatus, setFormStatus] = useState<WorkOrderStatus>("open");
  const [dueDate, setDueDate] = useState("");
  const [estimatedCost, setEstimatedCost] = useState("");
  const [description, setDescription] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const listReqIdRef = useRef(0);
  const inspReqIdRef = useRef(0);

  useEffect(() => {
    setStatusFilter(initialStatus);
    setStatusesParam(initialStatuses);
    setPriorityFilter(initialPriority);
    setPrioritiesParam(initialPriorities);
    setOverdueOnly(initialOverdue);
    setAssignedToFilter(initialAssignedTo);
    setSearchInput(initialSearch);
    setDebouncedSearch(initialSearch.trim());
    setOffset(0);
  }, [
    savedSearchId,
    initialStatus,
    initialStatuses,
    initialPriority,
    initialPriorities,
    initialOverdue,
    initialAssignedTo,
    initialSearch,
  ]);

  // Lazy-load lightweight asset & user lookup only when modal opens or filter needs it
  const { data: assetOptions = [] } = useQuery({
    queryKey: ["assets", "lookup", activeDomainId],
    queryFn: () => fetchAssetsLookup(undefined, 250),
    enabled: modalOpen,
  });

  const { data: userOptions = [] } = useQuery({
    queryKey: ["users", "lookup", activeDomainId],
    queryFn: fetchUsersLookup,
    enabled: modalOpen || Boolean(assignedToFilter),
  });

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setOffset(0);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    setOffset(0);
  }, [scopedAssetId]);

  useEffect(() => {
    if (overdueQuickFilterNonce > 0) {
      setStatusFilter("all");
      setStatusesParam(null);
      setOverdueOnly(true);
      setOffset(0);
    }
  }, [overdueQuickFilterNonce]);

  const openCreateModal = useCallback(
    (initialAssetId?: string, initialInspectionId?: string) => {
      setEditingWo(null);
      setFormError(null);
      setAssetSearchFilter("");
      setFormAssetId(initialAssetId ?? scopedAssetId ?? "");
      setFormInspectionId(initialInspectionId ?? "");
      setFormAssignedUserId("");
      setSiteAddress("");
      setTitle("");
      setPriority("medium");
      setFormStatus("open");
      setDueDate("");
      setEstimatedCost("");
      setDescription("");
      setModalOpen(true);
    },
    [scopedAssetId],
  );

  useEffect(() => {
    if (autoOpenCreateNonce > 0 && canManageWorkOrders) {
      openCreateModal(
        scopedAssetId ?? undefined,
        prefillInspectionId ?? undefined,
      );
    }
  }, [
    autoOpenCreateNonce,
    canManageWorkOrders,
    scopedAssetId,
    prefillInspectionId,
    openCreateModal,
  ]);

  const openEditModal = (wo: WorkOrder) => {
    setEditingWo(wo);
    setFormError(null);
    setAssetSearchFilter("");
    setFormAssetId(wo.asset_id ?? "");
    setFormInspectionId(wo.inspection_id ?? "");
    setFormAssignedUserId(wo.assigned_user_id ?? "");
    setSiteAddress(wo.site_address ?? "");
    setTitle(wo.title);
    setPriority(wo.priority);
    setFormStatus(wo.status);
    setDueDate(wo.due_date ?? "");
    setEstimatedCost(
      wo.estimated_cost !== null ? String(wo.estimated_cost) : "",
    );
    setDescription(wo.description ?? "");
    setModalOpen(true);
  };

  useEffect(() => {
    if (!modalOpen || !formAssetId) {
      setAssetInspections([]);
      return;
    }
    const reqId = ++inspReqIdRef.current;
    setLoadingAssetInspections(true);
    void (async () => {
      try {
        const list = await fetchAssetInspections(formAssetId);
        if (reqId !== inspReqIdRef.current) return;
        setAssetInspections(list);
      } catch {
        if (reqId === inspReqIdRef.current) {
          setAssetInspections([]);
        }
      } finally {
        if (reqId === inspReqIdRef.current) {
          setLoadingAssetInspections(false);
        }
      }
    })();
  }, [modalOpen, formAssetId]);

  useEffect(() => {
    if (!onFilterStateChange) return;
    const cfg: SavedSearchFilterConfig = {};
    if (statusFilter !== "all") {
      cfg.status = [statusFilter];
    } else if (statusesParam) {
      cfg.status = statusesParam.split(",").filter(Boolean);
    }
    if (priorityFilter !== "all") {
      cfg.priority = [priorityFilter];
    } else if (prioritiesParam) {
      cfg.priority = prioritiesParam.split(",").filter(Boolean);
    }
    if (overdueOnly) cfg.overdue = true;
    if (assignedToFilter) cfg.assigned_to = assignedToFilter;
    if (debouncedSearch) cfg.search = debouncedSearch;
    onFilterStateChange(cfg);
  }, [
    statusFilter,
    statusesParam,
    priorityFilter,
    prioritiesParam,
    overdueOnly,
    assignedToFilter,
    debouncedSearch,
    onFilterStateChange,
  ]);

  const activeFilters = useMemo<WorkOrderListParams>(() => {
    const params: WorkOrderListParams = {
      limit: PAGE_SIZE,
      offset,
    };
    if (savedSearchId) params.saved_search_id = savedSearchId;
    if (statusFilter !== "all") {
      params.status = statusFilter;
    } else if (statusesParam) {
      params.statuses = statusesParam;
    }
    if (priorityFilter !== "all") {
      params.priority = priorityFilter;
    } else if (prioritiesParam) {
      params.priorities = prioritiesParam;
    }
    if (scopedAssetId) params.asset_id = scopedAssetId;
    if (overdueOnly) params.overdue = true;
    if (assignedToFilter) params.assigned_to = assignedToFilter;
    if (debouncedSearch) params.search = debouncedSearch;
    return params;
  }, [
    offset,
    savedSearchId,
    statusFilter,
    statusesParam,
    priorityFilter,
    prioritiesParam,
    scopedAssetId,
    overdueOnly,
    assignedToFilter,
    debouncedSearch,
  ]);

  const loadWorkOrders = useCallback(async () => {
    const reqId = ++listReqIdRef.current;
    setLoading(true);
    try {
      const res = await fetchWorkOrders(activeFilters);
      if (reqId !== listReqIdRef.current) return;
      setItems(res.items);
      setTotal(res.total);
    } catch (error) {
      if (reqId !== listReqIdRef.current) return;
      onNotify(
        "error",
        error instanceof Error ? error.message : "Failed to load work orders.",
      );
    } finally {
      if (reqId === listReqIdRef.current) {
        setLoading(false);
      }
    }
  }, [activeFilters, onNotify]);

  useEffect(() => {
    void loadWorkOrders();
  }, [loadWorkOrders, refreshKey]);

  const filteredAssetOptions = useMemo(() => {
    const q = assetSearchFilter.trim().toLowerCase();
    if (!q) return assetOptions;
    return assetOptions.filter(
      (a) =>
        a.asset_tag.toLowerCase().includes(q) ||
        a.name.toLowerCase().includes(q) ||
        a.asset_type_label.toLowerCase().includes(q) ||
        a.id === formAssetId,
    );
  }, [assetOptions, assetSearchFilter, formAssetId]);

  const handleTransitionStatus = async (
    wo: WorkOrder,
    nextStatus: WorkOrderStatus,
  ) => {
    setBusyId(wo.id);
    try {
      await updateWorkOrder(wo.id, { status: nextStatus });
      await Promise.all([loadWorkOrders(), onMutated()]);
      onNotify(
        "success",
        nextStatus === "completed"
          ? `Completed work order "${wo.title}".`
          : `Updated work order status to "${WO_STATUS_BADGE[nextStatus].label}".`,
      );
    } catch (error) {
      onNotify(
        "error",
        error instanceof Error ? error.message : "Failed to update work order.",
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (wo: WorkOrder) => {
    if (!window.confirm(`Delete work order "${wo.title}"?`)) {
      return;
    }
    setBusyId(wo.id);
    try {
      await deleteWorkOrder(wo.id);
      await Promise.all([loadWorkOrders(), onMutated()]);
      onNotify("success", "Work order deleted.");
    } catch (error) {
      onNotify(
        "error",
        error instanceof Error ? error.message : "Failed to delete work order.",
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleModalSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);

    if (!title.trim()) {
      setFormError("Work order title is required.");
      return;
    }

    let costNum: number | null = null;
    if (estimatedCost.trim()) {
      const parsed = Number(estimatedCost);
      if (!Number.isFinite(parsed) || parsed < 0) {
        setFormError("Estimated cost must be a non-negative number.");
        return;
      }
      costNum = parsed;
    }

    setSubmitting(true);
    try {
      const normalizedAssetId = formAssetId || null;
      if (editingWo) {
        await updateWorkOrder(editingWo.id, {
          asset_id: normalizedAssetId,
          inspection_id: normalizedAssetId ? formInspectionId || null : null,
          assigned_user_id: formAssignedUserId || null,
          title: title.trim(),
          description: description.trim() || null,
          priority,
          status: formStatus,
          estimated_cost: costNum,
          due_date: dueDate || null,
          site_address: siteAddress.trim() || null,
        });
        onNotify("success", `Updated work order "${title.trim()}".`);
      } else {
        await createWorkOrder({
          asset_id: normalizedAssetId,
          inspection_id: normalizedAssetId ? formInspectionId || null : null,
          assigned_user_id: formAssignedUserId || null,
          title: title.trim(),
          description: description.trim() || null,
          priority,
          status: formStatus,
          estimated_cost: costNum,
          due_date: dueDate || null,
          site_address: siteAddress.trim() || null,
        });
        onNotify("success", `Created work order "${title.trim()}".`);
      }
      setModalOpen(false);
      await Promise.all([loadWorkOrders(), onMutated()]);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : "Failed to save work order.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetFilters = () => {
    setSearchInput("");
    setDebouncedSearch("");
    setStatusFilter("all");
    setStatusesParam(null);
    setPriorityFilter("all");
    setPrioritiesParam(null);
    setOverdueOnly(false);
    setAssignedToFilter("");
    setOffset(0);
    if (scopedAssetId) {
      onClearScopedAsset();
    }
    onResetAllFilters?.();
  };

  const startRow = total === 0 ? 0 : offset + 1;
  const endRow = Math.min(offset + items.length, total);

  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-6 py-5">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Work Orders
            </h2>
            <p className="text-sm text-slate-600">
              Search, assign, complete, and track asset-linked and general
              operations work orders.
            </p>
          </div>
          {canManageWorkOrders && (
            <button
              type="button"
              onClick={() => openCreateModal()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-slate-800"
            >
              <Plus className="h-4 w-4" />
              New Work Order
            </button>
          )}
        </div>

        <div className="space-y-3 border-b border-slate-100 bg-slate-50/60 px-6 py-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex flex-wrap rounded-lg border border-slate-200 bg-white p-0.5">
              {STATUS_TABS.map((tab) => {
                const active = statusFilter === tab.id && !statusesParam;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setStatusesParam(null);
                      setStatusFilter(tab.id);
                      setOffset(0);
                    }}
                    className={`rounded-md px-3 py-1 text-xs font-medium transition ${
                      active
                        ? "bg-slate-900 text-white"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setAssignedToFilter((prev) => (prev === "me" ? "" : "me"));
                  setOffset(0);
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                  assignedToFilter === "me"
                    ? "border-slate-900 bg-slate-900 text-white"
                    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
                }`}
              >
                <UserCheck className="h-3.5 w-3.5" />
                Assigned to Me
              </button>

              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={overdueOnly}
                  onChange={(e) => {
                    setOverdueOnly(e.target.checked);
                    setOffset(0);
                  }}
                  className="h-3.5 w-3.5 rounded border-slate-300"
                />
                Overdue Only
              </label>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative min-w-[220px] flex-1">
              <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search title, description, address, asset tag..."
                className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pr-3 pl-9 text-sm focus:border-slate-900 focus:outline-none"
              />
            </div>

            <select
              value={priorityFilter}
              onChange={(e) => {
                setPrioritiesParam(null);
                setPriorityFilter(
                  e.target.value as "all" | WorkOrderPriority,
                );
                setOffset(0);
              }}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 focus:border-slate-900 focus:outline-none"
            >
              <option value="all">All Priorities</option>
              <option value="critical">Critical</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>

            {scopedAssetId && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-200 bg-sky-50 px-3 py-1 text-xs font-medium text-sky-800">
                <span>Asset: {scopedAssetLabel ?? "Selected"}</span>
                <button
                  type="button"
                  onClick={onClearScopedAsset}
                  title="Clear asset filter"
                  className="rounded-full p-0.5 hover:bg-sky-100"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            )}

            <button
              type="button"
              onClick={handleResetFilters}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset
            </button>
          </div>
        </div>

        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Loading work orders...
          </div>
        ) : items.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No matching work orders found.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {items.map((wo) => {
              const isBusy = busyId === wo.id;
              const isActive =
                wo.status === "open" || wo.status === "in_progress";
              return (
                <div
                  key={wo.id}
                  className="flex flex-col justify-between gap-4 px-6 py-4 hover:bg-slate-50/70 lg:flex-row lg:items-center"
                >
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded px-2 py-0.5 text-[11px] font-semibold uppercase ${WO_PRIORITY_BADGE[wo.priority]}`}
                      >
                        {wo.priority}
                      </span>
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${WO_STATUS_BADGE[wo.status].className}`}
                      >
                        {WO_STATUS_BADGE[wo.status].label}
                      </span>
                      {wo.is_overdue && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-700">
                          <AlertTriangle className="h-3 w-3" />
                          Overdue
                        </span>
                      )}
                      {wo.asset_id ? (
                        <>
                          <span className="font-mono text-xs font-semibold text-slate-700">
                            {wo.asset_tag ?? "—"}
                          </span>
                          <span className="text-xs text-slate-500">
                            {wo.asset_name}
                            {wo.asset_type_label
                              ? ` (${wo.asset_type_label})`
                              : ""}
                          </span>
                        </>
                      ) : (
                        <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                          {wo.site_address || "General Operations Task"}
                        </span>
                      )}
                    </div>

                    <h3 className="text-sm font-semibold text-slate-900">
                      {wo.title}
                    </h3>

                    {wo.description && (
                      <p className="text-xs leading-relaxed text-slate-600">
                        {wo.description}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-4 text-xs text-slate-500">
                      <span>Due: {wo.due_date ?? "Unscheduled"}</span>
                      <span>
                        Assignee:{" "}
                        <strong className="font-medium text-slate-700">
                          {wo.assigned_user_name ?? "Unassigned"}
                        </strong>
                      </span>
                      {wo.site_address && wo.asset_id && (
                        <span>Location: {wo.site_address}</span>
                      )}
                      {wo.estimated_cost !== null && (
                        <span>
                          Est. Cost: ${wo.estimated_cost.toLocaleString()}
                        </span>
                      )}
                      {wo.completed_at && (
                        <span className="text-emerald-700">
                          Completed: {formatDateTime(wo.completed_at)}
                        </span>
                      )}
                      {wo.schedule_name && (
                        <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">
                          <CalendarClock className="h-3 w-3" />
                          {wo.schedule_name}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 lg:shrink-0">
                    {canManageWorkOrders && isActive && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          void handleTransitionStatus(wo, "completed")
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-emerald-700 disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Complete
                      </button>
                    )}

                    {canManageWorkOrders && (
                      <select
                        value={wo.status}
                        disabled={isBusy}
                        onChange={(e) =>
                          void handleTransitionStatus(
                            wo,
                            e.target.value as WorkOrderStatus,
                          )
                        }
                        aria-label="Work order status"
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-slate-900 focus:outline-none disabled:opacity-50"
                      >
                        <option value="open">Open</option>
                        <option value="in_progress">In Progress</option>
                        <option value="completed">Completed</option>
                        <option value="cancelled">Cancelled</option>
                      </select>
                    )}

                    {wo.asset_id && (
                      <button
                        type="button"
                        onClick={() => onLocateOnMap(wo.asset_id!)}
                        title="Locate asset on Map View"
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                      >
                        <MapPin className="h-3.5 w-3.5" />
                        Map
                      </button>
                    )}

                    {canManageWorkOrders && (
                      <>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => openEditModal(wo)}
                          title="Edit work order"
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleDelete(wo)}
                          title="Delete work order"
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-6 py-3 text-xs text-slate-600">
          <div>
            Showing <span className="font-semibold">{startRow}</span>–
            <span className="font-semibold">{endRow}</span> of{" "}
            <span className="font-semibold">{total}</span> work orders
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

      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-xl bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-50 text-amber-700">
                  <Wrench className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-base font-semibold text-slate-900">
                    {editingWo
                      ? `Edit Work Order (${editingWo.asset_tag ?? "General"})`
                      : "Create Work Order"}
                  </h3>
                  <p className="text-xs text-slate-500">
                    Create an asset-linked repair or a standalone operations/facility
                    work order.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form
              onSubmit={handleModalSubmit}
              className="space-y-4 overflow-y-auto px-6 py-5"
            >
              {formError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
                  {formError}
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Linked GIS Asset (optional — leave blank for Solid Waste / Facilities tasks)
                </label>
                <input
                  type="text"
                  value={assetSearchFilter}
                  onChange={(e) => setAssetSearchFilter(e.target.value)}
                  placeholder="Quick-filter asset dropdown by tag or name..."
                  className="mb-1.5 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs focus:border-slate-900 focus:bg-white focus:outline-none"
                />
                <select
                  value={formAssetId}
                  onChange={(e) => {
                    setFormAssetId(e.target.value);
                    setFormInspectionId("");
                  }}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                >
                  <option value="">Unlinked / General Location Work Order</option>
                  {filteredAssetOptions.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.asset_tag} — {a.name} ({a.asset_type_label})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Site Address / Building Location (optional)
                </label>
                <input
                  type="text"
                  value={siteAddress}
                  onChange={(e) => setSiteAddress(e.target.value)}
                  placeholder="e.g. 215 Church Ave SW, Municipal Building Room B"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Title *
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Replace sheared main stem on hydrant"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                  required
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Priority
                  </label>
                  <select
                    value={priority}
                    onChange={(e) =>
                      setPriority(e.target.value as WorkOrderPriority)
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                    <option value="critical">Critical</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Status
                  </label>
                  <select
                    value={formStatus}
                    onChange={(e) =>
                      setFormStatus(e.target.value as WorkOrderStatus)
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                  >
                    <option value="open">Open</option>
                    <option value="in_progress">In Progress</option>
                    <option value="completed">Completed</option>
                    <option value="cancelled">Cancelled</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Assigned To
                  </label>
                  <select
                    value={formAssignedUserId}
                    onChange={(e) => setFormAssignedUserId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                  >
                    <option value="">Unassigned</option>
                    {userOptions.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.full_name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Due Date
                  </label>
                  <input
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Estimated Cost ($)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={estimatedCost}
                    onChange={(e) => setEstimatedCost(e.target.value)}
                    placeholder="0.00"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                  />
                </div>
              </div>

              {formAssetId && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Linked Inspection (optional)
                  </label>
                  <select
                    value={formInspectionId}
                    onChange={(e) => setFormInspectionId(e.target.value)}
                    disabled={loadingAssetInspections}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-slate-900 focus:outline-none disabled:bg-slate-50"
                  >
                    <option value="">None (Standalone Work Order)</option>
                    {assetInspections.map((insp) => (
                      <option key={insp.id} value={insp.id}>
                        {insp.condition_score !== null
                          ? `Score ${insp.condition_score}/5`
                          : "Scheduled"}{" "}
                        · {insp.inspector_name} ·{" "}
                        {insp.inspected_at
                          ? new Date(insp.inspected_at).toLocaleDateString()
                          : insp.due_date ?? "Pending"}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Description &amp; Crew Instructions
                </label>
                <textarea
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Repair scope, parts needed, safety/traffic notes..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                />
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
                    : editingWo
                      ? "Save Changes"
                      : "Create Work Order"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
