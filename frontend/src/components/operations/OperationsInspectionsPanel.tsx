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
  ClipboardCheck,
  MapPin,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  UserCheck,
  Wrench,
  X,
} from "lucide-react";
import { fetchUsersLookup } from "../../api/dashboard";
import {
  createAssetInspection,
  deleteInspection,
  fetchAssetsLookup,
  fetchInspections,
  updateInspection,
} from "../../api/gis";
import type { AuthUser } from "../../types/admin";
import type { SavedSearchFilterConfig } from "../../types/dashboard";
import type {
  Inspection,
  InspectionListParams,
  InspectionResultCode,
  InspectionStatus,
} from "../../types/gis";
import {
  INSPECTION_STATUS_BADGE,
  conditionBadgeClass,
  formatDateTime,
} from "../../utils/format";

type ScoreBucket = "all" | "poor" | "fair" | "good";

const PAGE_SIZE = 20;

const SCORE_LABELS: Record<number, string> = {
  1: "1 · Critical",
  2: "2 · Poor",
  3: "3 · Fair",
  4: "4 · Good",
  5: "5 · Excellent",
};

const STATUS_TABS: Array<{ id: "all" | InspectionStatus; label: string }> = [
  { id: "all", label: "All" },
  { id: "scheduled", label: "Scheduled" },
  { id: "completed", label: "Completed" },
  { id: "cancelled", label: "Cancelled" },
];

interface OperationsInspectionsPanelProps {
  currentUser: AuthUser;
  activeDomainId: string | null;
  resultCodes: InspectionResultCode[];
  scopedAssetId: string | null;
  scopedAssetLabel: string | null;
  savedSearchId?: string | null;
  initialStatus?: "all" | InspectionStatus;
  initialStatuses?: string | null;
  initialOverdue?: boolean;
  initialAssignedTo?: string;
  initialSearch?: string;
  autoOpenFormNonce: number;
  refreshKey: number;
  onClearScopedAsset: () => void;
  onResetAllFilters?: () => void;
  onFilterStateChange?: (cfg: SavedSearchFilterConfig) => void;
  onLocateOnMap: (assetId: string) => void;
  onCreateFollowUpWorkOrder: (
    asset: { id: string; label: string },
    inspectionId: string,
  ) => void;
  onMutated: () => Promise<void>;
  onNotify: (kind: "success" | "error", text: string) => void;
}

export function OperationsInspectionsPanel({
  currentUser,
  activeDomainId,
  resultCodes,
  scopedAssetId,
  scopedAssetLabel,
  savedSearchId = null,
  initialStatus = "all",
  initialStatuses = null,
  initialOverdue = false,
  initialAssignedTo = "",
  initialSearch = "",
  autoOpenFormNonce,
  refreshKey,
  onClearScopedAsset,
  onResetAllFilters,
  onFilterStateChange,
  onLocateOnMap,
  onCreateFollowUpWorkOrder,
  onMutated,
  onNotify,
}: OperationsInspectionsPanelProps) {
  const canCreateInspections =
    currentUser.permissions.includes("inspections:create");
  const canManageWorkOrders =
    currentUser.permissions.includes("work_orders:manage");

  const [statusFilter, setStatusFilter] = useState<"all" | InspectionStatus>(
    initialStatus,
  );
  const [statusesParam, setStatusesParam] = useState<string | null>(
    initialStatuses,
  );
  const [overdueOnly, setOverdueOnly] = useState(initialOverdue);
  const [assignedToFilter, setAssignedToFilter] = useState(initialAssignedTo);
  const [searchInput, setSearchInput] = useState(initialSearch);
  const [debouncedSearch, setDebouncedSearch] = useState(initialSearch.trim());
  const [scoreBucket, setScoreBucket] = useState<ScoreBucket>("all");
  const [offset, setOffset] = useState(0);

  const [items, setItems] = useState<Inspection[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [completingInspection, setCompletingInspection] =
    useState<Inspection | null>(null);
  const [assetSearchFilter, setAssetSearchFilter] = useState("");
  const [selectedAssetId, setSelectedAssetId] = useState("");
  const [score, setScore] = useState<number>(4);
  const [inspectorName, setInspectorName] = useState("");
  const [assignedUserId, setAssignedUserId] = useState("");
  const [inspectedAtLocal, setInspectedAtLocal] = useState("");
  const [resultCodeId, setResultCodeId] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);

  const listReqIdRef = useRef(0);

  // Sync external URL filter changes
  useEffect(() => {
    setStatusFilter(initialStatus);
    setStatusesParam(initialStatuses);
    setOverdueOnly(initialOverdue);
    setAssignedToFilter(initialAssignedTo);
    setSearchInput(initialSearch);
    setDebouncedSearch(initialSearch.trim());
    setOffset(0);
  }, [
    savedSearchId,
    initialStatus,
    initialStatuses,
    initialOverdue,
    initialAssignedTo,
    initialSearch,
  ]);

  // Lazy-load lightweight asset & user lookup only when the form or filter needs them
  const { data: assetOptions = [] } = useQuery({
    queryKey: ["assets", "lookup", activeDomainId],
    queryFn: () => fetchAssetsLookup(undefined, 250),
    enabled: formOpen,
  });

  const { data: userOptions = [] } = useQuery({
    queryKey: ["users", "lookup", activeDomainId],
    queryFn: fetchUsersLookup,
    enabled: formOpen || Boolean(assignedToFilter),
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
    if (scopedAssetId) {
      setSelectedAssetId(scopedAssetId);
    }
  }, [scopedAssetId]);

  const openNewInspectionForm = useCallback(() => {
    setCompletingInspection(null);
    setScore(4);
    setInspectorName("");
    setAssignedUserId(currentUser.id);
    setInspectedAtLocal("");
    setResultCodeId("");
    setNotes("");
    setAssetSearchFilter("");
    if (scopedAssetId) {
      setSelectedAssetId(scopedAssetId);
    }
    setFormOpen(true);
  }, [scopedAssetId, currentUser.id]);

  const openCompleteScheduledForm = (insp: Inspection) => {
    setCompletingInspection(insp);
    setSelectedAssetId(insp.asset_id);
    setScore(insp.condition_score ?? 4);
    setInspectorName(
      insp.inspector_name === "Unassigned" ? "" : insp.inspector_name,
    );
    setAssignedUserId(insp.assigned_user_id ?? currentUser.id);
    setInspectedAtLocal("");
    setResultCodeId(insp.result_code_id ?? "");
    setNotes(insp.notes ?? "");
    setFormOpen(true);
  };

  useEffect(() => {
    if (autoOpenFormNonce > 0 && canCreateInspections) {
      openNewInspectionForm();
    }
  }, [autoOpenFormNonce, canCreateInspections, openNewInspectionForm]);

  useEffect(() => {
    if (!selectedAssetId && assetOptions[0]) {
      setSelectedAssetId(scopedAssetId ?? assetOptions[0].id);
    }
  }, [assetOptions, selectedAssetId, scopedAssetId]);

  // Keep parent informed of current filter config for "Save Queue"
  useEffect(() => {
    if (!onFilterStateChange) return;
    const cfg: SavedSearchFilterConfig = {};
    if (statusFilter !== "all") {
      cfg.status = [statusFilter];
    } else if (statusesParam) {
      cfg.status = statusesParam.split(",").filter(Boolean);
    }
    if (overdueOnly) cfg.overdue = true;
    if (assignedToFilter) cfg.assigned_to = assignedToFilter;
    if (debouncedSearch) cfg.search = debouncedSearch;
    onFilterStateChange(cfg);
  }, [
    statusFilter,
    statusesParam,
    overdueOnly,
    assignedToFilter,
    debouncedSearch,
    onFilterStateChange,
  ]);

  const activeFilters = useMemo<InspectionListParams>(() => {
    const params: InspectionListParams = {
      limit: PAGE_SIZE,
      offset,
    };
    if (savedSearchId) params.saved_search_id = savedSearchId;
    if (statusFilter !== "all") {
      params.status = statusFilter;
    } else if (statusesParam) {
      params.statuses = statusesParam;
    }
    if (overdueOnly) params.overdue = true;
    if (assignedToFilter) params.assigned_to = assignedToFilter;
    if (scopedAssetId) params.asset_id = scopedAssetId;
    if (scoreBucket === "poor") {
      params.min_score = 1;
      params.max_score = 2;
    } else if (scoreBucket === "fair") {
      params.min_score = 3;
      params.max_score = 3;
    } else if (scoreBucket === "good") {
      params.min_score = 4;
      params.max_score = 5;
    }
    if (debouncedSearch) params.search = debouncedSearch;
    return params;
  }, [
    offset,
    savedSearchId,
    statusFilter,
    statusesParam,
    overdueOnly,
    assignedToFilter,
    scopedAssetId,
    scoreBucket,
    debouncedSearch,
  ]);

  const loadInspections = useCallback(async () => {
    const reqId = ++listReqIdRef.current;
    setLoading(true);
    try {
      const res = await fetchInspections(activeFilters);
      if (reqId !== listReqIdRef.current) return;
      setItems(res.items);
      setTotal(res.total);
    } catch (error) {
      if (reqId !== listReqIdRef.current) return;
      onNotify(
        "error",
        error instanceof Error ? error.message : "Failed to load inspections.",
      );
    } finally {
      if (reqId === listReqIdRef.current) {
        setLoading(false);
      }
    }
  }, [activeFilters, onNotify]);

  useEffect(() => {
    void loadInspections();
  }, [loadInspections, refreshKey]);

  const filteredAssetOptions = useMemo(() => {
    const q = assetSearchFilter.trim().toLowerCase();
    if (!q) return assetOptions;
    return assetOptions.filter(
      (a) =>
        a.asset_tag.toLowerCase().includes(q) ||
        a.name.toLowerCase().includes(q) ||
        a.asset_type_label.toLowerCase().includes(q) ||
        a.id === selectedAssetId,
    );
  }, [assetOptions, assetSearchFilter, selectedAssetId]);

  const selectedResultCode = useMemo(
    () => resultCodes.find((c) => c.id === resultCodeId) ?? null,
    [resultCodes, resultCodeId],
  );

  const handleSubmitInspection = async (event: FormEvent) => {
    event.preventDefault();
    if (!completingInspection && !selectedAssetId) {
      onNotify("error", "Please select an asset to inspect.");
      return;
    }

    let isoInspectedAt: string | null = null;
    if (inspectedAtLocal.trim()) {
      const parsed = new Date(inspectedAtLocal);
      if (Number.isNaN(parsed.getTime())) {
        onNotify("error", "Invalid inspection date/time.");
        return;
      }
      isoInspectedAt = parsed.toISOString();
    }

    setSaving(true);
    try {
      const saved = completingInspection
        ? await updateInspection(completingInspection.id, {
            status: "completed",
            condition_score: score,
            inspector_name: inspectorName.trim() || null,
            assigned_user_id: assignedUserId || null,
            notes: notes.trim() || null,
            inspected_at: isoInspectedAt,
            result_code_id: resultCodeId || null,
          })
        : await createAssetInspection(selectedAssetId, {
            status: "completed",
            condition_score: score,
            inspector_name: inspectorName.trim() || null,
            assigned_user_id: assignedUserId || null,
            notes: notes.trim() || null,
            inspected_at: isoInspectedAt,
            result_code_id: resultCodeId || null,
          });

      setCompletingInspection(null);
      setNotes("");
      setInspectorName("");
      setInspectedAtLocal("");
      setResultCodeId("");
      setFormOpen(false);
      await Promise.all([loadInspections(), onMutated()]);

      const autoFollowUp = saved.auto_created_inspection;
      onNotify(
        "success",
        autoFollowUp
          ? `Completed inspection (score ${saved.condition_score}/5) for ${saved.asset_tag ?? "asset"} — auto-scheduled follow-up inspection (due ${autoFollowUp.due_date ?? "soon"}).`
          : `Completed inspection (score ${saved.condition_score}/5) for ${saved.asset_tag ?? "asset"}.`,
      );
    } catch (error) {
      onNotify(
        "error",
        error instanceof Error ? error.message : "Failed to save inspection.",
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (insp: Inspection) => {
    if (
      !window.confirm(
        `Delete inspection record on ${insp.asset_tag ?? "this asset"}? The asset's condition score will automatically recompute.`,
      )
    ) {
      return;
    }
    setBusyId(insp.id);
    try {
      await deleteInspection(insp.id);
      await Promise.all([loadInspections(), onMutated()]);
      onNotify("success", "Inspection deleted.");
    } catch (error) {
      onNotify(
        "error",
        error instanceof Error ? error.message : "Failed to delete inspection.",
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleResetFilters = () => {
    setStatusFilter("all");
    setStatusesParam(null);
    setOverdueOnly(false);
    setAssignedToFilter("");
    setSearchInput("");
    setDebouncedSearch("");
    setScoreBucket("all");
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
      {canCreateInspections && formOpen && (
        <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="mb-4 flex items-center justify-between border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <ClipboardCheck className="h-5 w-5 text-sky-600" />
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  {completingInspection
                    ? `Complete Scheduled Inspection (${completingInspection.asset_tag ?? "Asset"})`
                    : "Complete Inspection"}
                </h3>
                <p className="text-xs text-slate-500">
                  Syncs <code>gis.assets.condition_score</code> automatically and
                  applies any result-code follow-up rules.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setFormOpen(false);
                setCompletingInspection(null);
              }}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              title="Close form"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <form onSubmit={handleSubmitInspection} className="space-y-4">
            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Target Asset *
                </label>
                {completingInspection ? (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-800">
                    <span className="font-mono font-semibold">
                      {completingInspection.asset_tag}
                    </span>{" "}
                    — {completingInspection.asset_name}
                    {completingInspection.due_date && (
                      <span className="ml-2 text-xs text-slate-500">
                        (Due {completingInspection.due_date})
                      </span>
                    )}
                  </div>
                ) : (
                  <>
                    <input
                      type="text"
                      value={assetSearchFilter}
                      onChange={(e) => setAssetSearchFilter(e.target.value)}
                      placeholder="Quick-filter asset dropdown by tag or name..."
                      className="mb-1.5 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs focus:border-slate-900 focus:bg-white focus:outline-none"
                    />
                    <select
                      value={selectedAssetId}
                      onChange={(e) => setSelectedAssetId(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                      required
                    >
                      {filteredAssetOptions.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.asset_tag} — {a.name} ({a.asset_type_label})
                        </option>
                      ))}
                    </select>
                  </>
                )}
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Condition Rating *
                </label>
                <div className="grid grid-cols-5 gap-1.5">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setScore(n)}
                      className={`rounded-lg border px-2 py-2 text-center text-xs font-semibold transition ${
                        score === n
                          ? "border-slate-900 bg-slate-900 text-white shadow-xs"
                          : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      <div>{n}</div>
                      <div className="mt-0.5 text-[10px] font-normal opacity-80">
                        {SCORE_LABELS[n].split(" · ")[1]}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-4">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Result Code (Automation)
                </label>
                <select
                  value={resultCodeId}
                  onChange={(e) => setResultCodeId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                >
                  <option value="">None (Standard inspection)</option>
                  {resultCodes.map((rc) => (
                    <option key={rc.id} value={rc.id}>
                      {rc.label}
                      {rc.auto_create_inspection && rc.followup_interval_days
                        ? ` (+${rc.followup_interval_days}d follow-up)`
                        : ""}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Assigned User
                </label>
                <select
                  value={assignedUserId}
                  onChange={(e) => setAssignedUserId(e.target.value)}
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

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Inspector Name
                </label>
                <input
                  type="text"
                  value={inspectorName}
                  onChange={(e) => setInspectorName(e.target.value)}
                  placeholder={`${currentUser.full_name} (default)`}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Inspection Date &amp; Time (optional)
                </label>
                <input
                  type="datetime-local"
                  value={inspectedAtLocal}
                  onChange={(e) => setInspectedAtLocal(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                />
              </div>
            </div>

            {selectedResultCode?.auto_create_inspection &&
              selectedResultCode.followup_interval_days && (
                <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                  <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                  <div>
                    <span className="font-semibold">
                      Automatic follow-up enabled:
                    </span>{" "}
                    Submitting with <strong>{selectedResultCode.label}</strong>{" "}
                    will automatically schedule a new inspection on this asset
                    due in{" "}
                    <strong>
                      {selectedResultCode.followup_interval_days} day
                      {selectedResultCode.followup_interval_days === 1
                        ? ""
                        : "s"}
                    </strong>
                    .
                  </div>
                </div>
              )}

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Inspection Notes &amp; Findings
              </label>
              <textarea
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Document structural observations, pressure readings, debris levels, or needed repairs..."
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
              />
            </div>

            <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={() => {
                  setFormOpen(false);
                  setCompletingInspection(null);
                }}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
              >
                <ClipboardCheck className="h-4 w-4" />
                {saving ? "Saving Inspection..." : "Submit Inspection"}
              </button>
            </div>
          </form>
        </section>
      )}

      <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-6 py-5">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Inspections Log
            </h2>
            <p className="text-sm text-slate-600">
              Complete scheduled inspections, review condition history, and
              trigger follow-up inspections or work orders.
            </p>
          </div>
          {canCreateInspections && !formOpen && (
            <button
              type="button"
              onClick={openNewInspectionForm}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-slate-800"
            >
              <Plus className="h-4 w-4" />
              Complete Inspection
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
                placeholder="Search asset tag, asset name, inspector, or notes..."
                className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pr-3 pl-9 text-sm focus:border-slate-900 focus:outline-none"
              />
            </div>

            <select
              value={scoreBucket}
              onChange={(e) => {
                setScoreBucket(e.target.value as ScoreBucket);
                setOffset(0);
              }}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 focus:border-slate-900 focus:outline-none"
            >
              <option value="all">All Scores</option>
              <option value="poor">Critical / Poor (1–2)</option>
              <option value="fair">Fair (3)</option>
              <option value="good">Good / Excellent (4–5)</option>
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
            Loading inspections...
          </div>
        ) : items.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No matching inspection records found.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {items.map((insp) => {
              const isBusy = busyId === insp.id;
              const assetLabel = insp.asset_tag
                ? `${insp.asset_tag} · ${insp.asset_name ?? ""}`
                : insp.asset_name ?? "Asset";
              return (
                <div
                  key={insp.id}
                  className="flex flex-wrap items-start justify-between gap-4 px-6 py-4 hover:bg-slate-50/70"
                >
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${INSPECTION_STATUS_BADGE[insp.status].className}`}
                      >
                        {INSPECTION_STATUS_BADGE[insp.status].label}
                      </span>

                      {insp.condition_score !== null && (
                        <span
                          className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${conditionBadgeClass(insp.condition_score)}`}
                        >
                          Score {insp.condition_score}/5
                        </span>
                      )}

                      {insp.is_overdue && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-700">
                          <AlertTriangle className="h-3 w-3" />
                          Overdue
                        </span>
                      )}

                      {insp.result_code_label && (
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-xs font-medium text-slate-700">
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{
                              backgroundColor:
                                insp.result_code_color ?? "#64748b",
                            }}
                          />
                          {insp.result_code_label}
                        </span>
                      )}

                      <span className="font-mono text-xs font-semibold text-slate-900">
                        {insp.asset_tag ?? "—"}
                      </span>
                      <span className="text-sm font-medium text-slate-900">
                        {insp.asset_name}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
                      <span>
                        Inspector:{" "}
                        <span className="font-medium text-slate-700">
                          {insp.inspector_name}
                        </span>
                      </span>
                      {insp.assigned_user_name && (
                        <span>
                          Assigned:{" "}
                          <span className="font-medium text-slate-700">
                            {insp.assigned_user_name}
                          </span>
                        </span>
                      )}
                      {insp.inspected_at ? (
                        <span>
                          Completed: {formatDateTime(insp.inspected_at)}
                        </span>
                      ) : insp.due_date ? (
                        <span
                          className={
                            insp.is_overdue
                              ? "font-semibold text-rose-700"
                              : ""
                          }
                        >
                          Due: {insp.due_date}
                        </span>
                      ) : null}
                      {insp.schedule_name && (
                        <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">
                          <CalendarClock className="h-3 w-3" />
                          {insp.schedule_name}
                        </span>
                      )}
                      {insp.triggered_by_inspection_id && (
                        <span className="inline-flex items-center gap-1 rounded bg-amber-50 px-2 py-0.5 text-[11px] text-amber-800">
                          <Sparkles className="h-3 w-3" />
                          Auto Follow-Up
                        </span>
                      )}
                    </div>

                    {insp.notes && (
                      <p className="pt-0.5 text-sm leading-relaxed text-slate-700">
                        {insp.notes}
                      </p>
                    )}
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                    {canCreateInspections && insp.status === "scheduled" && (
                      <button
                        type="button"
                        onClick={() => openCompleteScheduledForm(insp)}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1 text-xs font-semibold text-white shadow-xs transition hover:bg-emerald-700"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Complete
                      </button>
                    )}

                    {canManageWorkOrders && (
                      <button
                        type="button"
                        onClick={() =>
                          onCreateFollowUpWorkOrder(
                            { id: insp.asset_id, label: assetLabel },
                            insp.id,
                          )
                        }
                        title="Create follow-up work order linked to this inspection"
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                      >
                        <Wrench className="h-3.5 w-3.5 text-amber-600" />
                        Create WO
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onLocateOnMap(insp.asset_id)}
                      title="Locate asset on Map View"
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                    >
                      <MapPin className="h-3.5 w-3.5" />
                      Map
                    </button>
                    {canCreateInspections && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleDelete(insp)}
                        title="Delete inspection"
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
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
            <span className="font-semibold">{total}</span> inspections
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
    </div>
  );
}
