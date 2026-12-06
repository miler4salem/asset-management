import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  CreditCard,
  DollarSign,
  FileText,
  Map as MapIcon,
  MapPin,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Users,
} from "lucide-react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { fetchSavedSearches, createSavedSearch } from "../../api/dashboard";
import { fetchAssetsLookup } from "../../api/gis";
import {
  addPermitFee,
  addPermitPerson,
  createPermit,
  deletePermit,
  deletePermitPayment,
  fetchLicenses,
  fetchPeople,
  fetchPermitDetail,
  fetchPermitSubtypes,
  fetchPermitsList,
  fetchPersonLicenses,
  recordPermitPayment,
  removePermitPerson,
  updatePermit,
  updatePermitFee,
  updatePermitTask,
} from "../../api/permitting";
import { useAuthDomain } from "../../contexts/AuthDomainContext";
import type { SavedSearchFilterConfig, SavedSearchInput } from "../../types/dashboard";
import type {
  PaymentMethod,
  PermitCreateInput,
  PermitDetail,
  PermitListParams,
  PermitPartyRole,
  PermitStatus,
  PermitSummary,
  PermitTask,
  PermitTaskStatus,
  PermitUpdateInput,
} from "../../types/permitting";
import {
  PERMIT_STATUS_BADGE,
  PERMIT_TASK_STATUS_BADGE,
  formatCurrency,
  formatDateTime,
} from "../../utils/format";
import { FilterChipsBar, type FilterChip } from "../dashboard/FilterChipsBar";
import { SaveSearchModal } from "../dashboard/SaveSearchModal";
import { PartiesLicensesPanel } from "./PartiesLicensesPanel";
import { PermitFormModal } from "./PermitFormModal";

const PAGE_SIZE = 25;

type PermitsTab = "permits" | "parties";

export function PermitsView() {
  const { authUser, activeDomainId, notify } = useAuthDomain();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  const canManagePermits =
    authUser?.permissions.includes("permits:manage") ?? false;
  const canReviewPermits =
    (authUser?.permissions.includes("permits:review") ?? false) ||
    canManagePermits;
  const canProcessPayments =
    authUser?.permissions.includes("permits:payments") ?? false;
  const canManageFees = canProcessPayments || canManagePermits;
  const canPublishShared =
    authUser !== null &&
    (authUser.roles.some((r) => r.code === "ADMIN") ||
      authUser.permissions.includes("permits:config"));

  const tabParam = searchParams.get("tab");
  const activeTab: PermitsTab = tabParam === "parties" ? "parties" : "permits";
  const savedSearchId = searchParams.get("savedSearchId");
  const urlStatus = searchParams.get("status") as PermitStatus | null;
  const urlStatuses = searchParams.get("statuses");
  const urlSubtypeId = searchParams.get("permit_subtype_id");
  const urlUnpaidRequired = searchParams.get("unpaid_required") === "true";
  const urlSearch = searchParams.get("search") ?? "";
  const urlPermitId = searchParams.get("permitId");
  const urlAction = searchParams.get("action");

  // Filters & Pagination (server-side!)
  const [searchInput, setSearchInput] = useState(urlSearch);
  const [debouncedSearch, setDebouncedSearch] = useState(urlSearch.trim());
  const [statusFilter, setStatusFilter] = useState<PermitStatus | "all">(
    urlStatus ?? "all",
  );
  const [statusesParam, setStatusesParam] = useState<string | null>(
    urlStatuses,
  );
  const [subtypeFilter, setSubtypeFilter] = useState<string>(
    urlSubtypeId ?? "all",
  );
  const [unpaidRequiredOnly, setUnpaidRequiredOnly] =
    useState(urlUnpaidRequired);
  const [offset, setOffset] = useState(0);

  const [permits, setPermits] = useState<PermitSummary[]>([]);
  const [totalPermits, setTotalPermits] = useState(0);
  const [loading, setLoading] = useState(true);

  // Selection & Detail
  const [selectedPermitId, setSelectedPermitId] = useState<string | null>(
    urlPermitId,
  );
  const [selectedPermit, setSelectedPermit] = useState<PermitDetail | null>(
    null,
  );
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [complianceError, setComplianceError] = useState<string | null>(null);

  // Create/Edit Modal & Save Search Modal
  const [formOpen, setFormOpen] = useState(false);
  const [formMode, setFormMode] = useState<"create" | "edit">("create");
  const [saveModalOpen, setSaveModalOpen] = useState(false);

  // Inline Party Attachment Form
  const [attachPersonId, setAttachPersonId] = useState("");
  const [attachRole, setAttachRole] = useState<PermitPartyRole>("applicant");
  const [attachPersonLicenseId, setAttachPersonLicenseId] = useState("");
  const [attachingParty, setAttachingParty] = useState(false);

  // Inline Task Review Note Editing
  const [editingTaskNotes, setEditingTaskNotes] = useState<
    Record<string, string>
  >({});
  const [busyTaskId, setBusyTaskId] = useState<string | null>(null);

  // Inline Fee & Payment Forms
  const [feeDesc, setFeeDesc] = useState("");
  const [feeAmount, setFeeAmount] = useState("");
  const [feeRequired, setFeeRequired] = useState(true);
  const [addingFee, setAddingFee] = useState(false);

  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("check");
  const [paymentRef, setPaymentRef] = useState("");
  const [recordingPayment, setRecordingPayment] = useState(false);

  const listReqRef = useRef(0);
  const lastActionRef = useRef(false);

  useEffect(() => {
    setSearchInput(urlSearch);
    setDebouncedSearch(urlSearch.trim());
    setStatusFilter(urlStatus ?? "all");
    setStatusesParam(urlStatuses);
    setSubtypeFilter(urlSubtypeId ?? "all");
    setUnpaidRequiredOnly(urlUnpaidRequired);
    setOffset(0);
  }, [
    savedSearchId,
    urlStatus,
    urlStatuses,
    urlSubtypeId,
    urlUnpaidRequired,
    urlSearch,
  ]);

  useEffect(() => {
    if (urlPermitId) {
      setSelectedPermitId(urlPermitId);
    }
  }, [urlPermitId]);

  useEffect(() => {
    if (urlAction === "new" && canManagePermits && !lastActionRef.current) {
      lastActionRef.current = true;
      setFormMode("create");
      setFormOpen(true);
    }
  }, [urlAction, canManagePermits]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setOffset(0);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const { data: subtypes = [] } = useQuery({
    queryKey: ["permitting", "subtypes", activeDomainId],
    queryFn: () => fetchPermitSubtypes({ activeOnly: false }),
    enabled: Boolean(authUser),
  });

  const { data: savedSearches = [] } = useQuery({
    queryKey: ["saved-searches", "permits", activeDomainId],
    queryFn: () => fetchSavedSearches("permits"),
    enabled: Boolean(authUser),
  });

  // Lazy-load lightweight asset lookup only when permit create/edit modal opens
  const { data: assetLookup = [] } = useQuery({
    queryKey: ["assets", "lookup", activeDomainId],
    queryFn: () => fetchAssetsLookup(undefined, 250),
    enabled: formOpen,
  });

  // Lazy-load parties & licenses only when Parties tab is open or a permit detail is viewed
  const shouldLoadParties =
    activeTab === "parties" || (selectedPermitId !== null && canManagePermits);

  const {
    data: people = [],
    refetch: refetchPeople,
  } = useQuery({
    queryKey: ["permitting", "people"],
    queryFn: () => fetchPeople(),
    enabled: shouldLoadParties,
  });

  const {
    data: licenses = [],
    refetch: refetchLicenses,
  } = useQuery({
    queryKey: ["permitting", "licenses"],
    queryFn: () => fetchLicenses(),
    enabled: activeTab === "parties",
  });

  const {
    data: personLicenses = [],
    refetch: refetchPersonLicenses,
  } = useQuery({
    queryKey: ["permitting", "person-licenses"],
    queryFn: () => fetchPersonLicenses(),
    enabled: shouldLoadParties,
  });

  useEffect(() => {
    if (people.length > 0 && !attachPersonId) {
      setAttachPersonId(people[0].id);
    }
  }, [people, attachPersonId]);

  const activeListParams = useMemo<PermitListParams>(() => {
    const params: PermitListParams = {
      limit: PAGE_SIZE,
      offset,
    };
    if (savedSearchId) params.saved_search_id = savedSearchId;
    if (statusFilter !== "all") {
      params.status = statusFilter;
    } else if (statusesParam) {
      params.statuses = statusesParam;
    }
    if (subtypeFilter !== "all") params.permit_subtype_id = subtypeFilter;
    if (unpaidRequiredOnly) params.unpaid_required = true;
    if (debouncedSearch) params.search = debouncedSearch;
    return params;
  }, [
    offset,
    savedSearchId,
    statusFilter,
    statusesParam,
    subtypeFilter,
    unpaidRequiredOnly,
    debouncedSearch,
  ]);

  const loadPermits = useCallback(async () => {
    const reqId = ++listReqRef.current;
    setLoading(true);
    try {
      const res = await fetchPermitsList(activeListParams);
      if (reqId !== listReqRef.current) return;
      setPermits(res.items);
      setTotalPermits(res.total);
      if (
        res.items.length > 0 &&
        (!selectedPermitId ||
          !res.items.some((item) => item.id === selectedPermitId))
      ) {
        if (!urlPermitId) {
          setSelectedPermitId(res.items[0].id);
        }
      } else if (res.items.length === 0) {
        setSelectedPermitId(null);
      }
    } catch (error) {
      if (reqId !== listReqRef.current) return;
      notify(
        "error",
        error instanceof Error
          ? error.message
          : "Could not load permits.",
      );
    } finally {
      if (reqId === listReqRef.current) {
        setLoading(false);
      }
    }
  }, [activeListParams, notify, selectedPermitId, urlPermitId]);

  useEffect(() => {
    if (activeTab === "permits") {
      void loadPermits();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, activeListParams, activeDomainId]);

  const loadPermitDetail = useCallback(
    async (permitId: string) => {
      setLoadingDetail(true);
      setComplianceError(null);
      try {
        const detail = await fetchPermitDetail(permitId);
        setSelectedPermit(detail);
        setPaymentAmount(
          detail.balance.balance_due > 0
            ? detail.balance.balance_due.toFixed(2)
            : "",
        );
      } catch (error) {
        notify(
          "error",
          error instanceof Error
            ? error.message
            : "Failed to load permit details.",
        );
      } finally {
        setLoadingDetail(false);
      }
    },
    [notify],
  );

  useEffect(() => {
    if (!selectedPermitId) {
      setSelectedPermit(null);
      return;
    }
    void loadPermitDetail(selectedPermitId);
  }, [selectedPermitId, loadPermitDetail]);

  const availableLicensesForAttachPerson = useMemo(
    () => personLicenses.filter((pl) => pl.person_id === attachPersonId),
    [personLicenses, attachPersonId],
  );

  const syncUpdatedPermit = async (detail: PermitDetail) => {
    setSelectedPermit(detail);
    setSelectedPermitId(detail.id);
    setPaymentAmount(
      detail.balance.balance_due > 0
        ? detail.balance.balance_due.toFixed(2)
        : "",
    );
    await Promise.all([
      loadPermits(),
      qc.invalidateQueries({ queryKey: ["dashboard", "permits"] }),
    ]);
  };

  const handleSavePermitModal = async (
    input: PermitCreateInput | PermitUpdateInput,
  ) => {
    if (formMode === "create") {
      const created = await createPermit(input as PermitCreateInput);
      await syncUpdatedPermit(created);
      notify("success", `Created permit ${created.permit_number}.`);
    } else if (selectedPermit) {
      const updated = await updatePermit(
        selectedPermit.id,
        input as PermitUpdateInput,
      );
      await syncUpdatedPermit(updated);
      notify("success", `Updated permit ${updated.permit_number}.`);
    }
  };

  const handleTransitionStatus = async (nextStatus: PermitStatus) => {
    if (!selectedPermit) return;
    setComplianceError(null);
    try {
      const updated = await updatePermit(selectedPermit.id, {
        status: nextStatus,
      });
      await syncUpdatedPermit(updated);
      notify(
        "success",
        `Permit ${updated.permit_number} moved to ${updated.status.replaceAll("_", " ")}.`,
      );
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Status update failed.";
      setComplianceError(message);
      notify("error", message);
    }
  };

  const handleDeletePermit = async () => {
    if (!selectedPermit) return;
    if (
      !window.confirm(
        `Delete permit ${selectedPermit.permit_number}? This removes its tasks, fees, and payments.`,
      )
    ) {
      return;
    }
    try {
      await deletePermit(selectedPermit.id);
      setSelectedPermitId(null);
      await Promise.all([
        loadPermits(),
        qc.invalidateQueries({ queryKey: ["dashboard", "permits"] }),
      ]);
      notify("success", "Permit deleted.");
    } catch (error) {
      notify(
        "error",
        error instanceof Error ? error.message : "Could not delete permit.",
      );
    }
  };

  const handleAttachParty = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedPermit || !attachPersonId) return;
    setAttachingParty(true);
    try {
      const updated = await addPermitPerson(selectedPermit.id, {
        person_id: attachPersonId,
        party_role: attachRole,
        person_license_id: attachPersonLicenseId || null,
      });
      setAttachPersonLicenseId("");
      await syncUpdatedPermit(updated);
      notify("success", "Attached party to permit.");
    } catch (error) {
      notify(
        "error",
        error instanceof Error ? error.message : "Could not attach party.",
      );
    } finally {
      setAttachingParty(false);
    }
  };

  const handleRemoveParty = async (linkId: string) => {
    if (!selectedPermit) return;
    try {
      const updated = await removePermitPerson(selectedPermit.id, linkId);
      await syncUpdatedPermit(updated);
      notify("success", "Removed party from permit.");
    } catch (error) {
      notify(
        "error",
        error instanceof Error ? error.message : "Could not remove party.",
      );
    }
  };

  const handleUpdateTaskStatus = async (
    task: PermitTask,
    nextStatus: PermitTaskStatus,
  ) => {
    if (!selectedPermit) return;
    setBusyTaskId(task.id);
    try {
      const noteValue =
        task.id in editingTaskNotes
          ? editingTaskNotes[task.id]
          : task.review_notes;
      const updated = await updatePermitTask(selectedPermit.id, task.id, {
        status: nextStatus,
        review_notes: noteValue ?? null,
      });
      await syncUpdatedPermit(updated);
      notify("success", `Updated task "${task.task_name}".`);
    } catch (error) {
      notify(
        "error",
        error instanceof Error ? error.message : "Could not update task.",
      );
    } finally {
      setBusyTaskId(null);
    }
  };

  const handleAddFee = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedPermit) return;
    const amount = Number(feeAmount);
    if (!feeDesc.trim() || !Number.isFinite(amount) || amount < 0) return;
    setAddingFee(true);
    try {
      const updated = await addPermitFee(selectedPermit.id, {
        description: feeDesc.trim(),
        amount_assessed: amount,
        is_required: feeRequired,
      });
      setFeeDesc("");
      setFeeAmount("");
      await syncUpdatedPermit(updated);
      notify("success", "Added fee line item.");
    } catch (error) {
      notify(
        "error",
        error instanceof Error ? error.message : "Could not add fee.",
      );
    } finally {
      setAddingFee(false);
    }
  };

  const handleWaiveFee = async (feeId: string) => {
    if (!selectedPermit) return;
    try {
      const updated = await updatePermitFee(selectedPermit.id, feeId, {
        status: "waived",
      });
      await syncUpdatedPermit(updated);
      notify("success", "Fee waived.");
    } catch (error) {
      notify(
        "error",
        error instanceof Error ? error.message : "Could not waive fee.",
      );
    }
  };

  const handleRecordPayment = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedPermit) return;
    const amount = Number(paymentAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      notify("error", "Payment amount must be greater than zero.");
      return;
    }
    setRecordingPayment(true);
    try {
      const updated = await recordPermitPayment(selectedPermit.id, {
        amount_paid: amount,
        payment_method: paymentMethod,
        reference_number: paymentRef.trim() || null,
      });
      setPaymentRef("");
      await syncUpdatedPermit(updated);
      notify(
        "success",
        `Recorded ${formatCurrency(amount)} payment and reconciled permit fees.`,
      );
    } catch (error) {
      notify(
        "error",
        error instanceof Error ? error.message : "Could not record payment.",
      );
    } finally {
      setRecordingPayment(false);
    }
  };

  const handleDeletePayment = async (paymentId: string) => {
    if (!selectedPermit) return;
    try {
      const updated = await deletePermitPayment(selectedPermit.id, paymentId);
      await syncUpdatedPermit(updated);
      notify("success", "Payment voided and fees recalculated.");
    } catch (error) {
      notify(
        "error",
        error instanceof Error ? error.message : "Could not remove payment.",
      );
    }
  };

  const handleShowTempGraphic = () => {
    if (
      !selectedPermit ||
      selectedPermit.longitude === null ||
      selectedPermit.latitude === null
    ) {
      return;
    }
    navigate(`/map?permitId=${selectedPermit.id}`);
  };

  const setTab = (nextTab: PermitsTab) => {
    const next = new URLSearchParams(searchParams);
    if (nextTab === "parties") {
      next.set("tab", "parties");
    } else {
      next.delete("tab");
    }
    setSearchParams(next);
  };

  const removeUrlParam = (key: string) => {
    const next = new URLSearchParams(searchParams);
    next.delete(key);
    setSearchParams(next);
  };

  const clearAllFilters = () => {
    setSearchInput("");
    setDebouncedSearch("");
    setStatusFilter("all");
    setStatusesParam(null);
    setSubtypeFilter("all");
    setUnpaidRequiredOnly(false);
    setOffset(0);
    setSearchParams(new URLSearchParams());
  };

  const activeSavedSearch = useMemo(
    () => savedSearches.find((s) => s.id === savedSearchId) ?? null,
    [savedSearches, savedSearchId],
  );

  const chips = useMemo<FilterChip[]>(() => {
    const list: FilterChip[] = [];
    if (activeSavedSearch) {
      list.push({
        key: "savedSearchId",
        label: `Queue: ${activeSavedSearch.name}`,
        onRemove: () => removeUrlParam("savedSearchId"),
      });
    }
    if (statusFilter !== "all") {
      list.push({
        key: "status",
        label: `Status: ${PERMIT_STATUS_BADGE[statusFilter].label}`,
        onRemove: () => {
          setStatusFilter("all");
          removeUrlParam("status");
        },
      });
    }
    if (statusesParam) {
      list.push({
        key: "statuses",
        label: `Statuses: ${statusesParam}`,
        onRemove: () => {
          setStatusesParam(null);
          removeUrlParam("statuses");
        },
      });
    }
    if (subtypeFilter !== "all") {
      const sub = subtypes.find((s) => s.id === subtypeFilter);
      list.push({
        key: "subtype",
        label: `Subtype: ${sub?.name ?? subtypeFilter}`,
        onRemove: () => {
          setSubtypeFilter("all");
          removeUrlParam("permit_subtype_id");
        },
      });
    }
    if (unpaidRequiredOnly) {
      list.push({
        key: "unpaid",
        label: "Unpaid Required Fees",
        onRemove: () => {
          setUnpaidRequiredOnly(false);
          removeUrlParam("unpaid_required");
        },
      });
    }
    if (debouncedSearch) {
      list.push({
        key: "search",
        label: `Search: "${debouncedSearch}"`,
        onRemove: () => {
          setSearchInput("");
          setDebouncedSearch("");
          removeUrlParam("search");
        },
      });
    }
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    activeSavedSearch,
    statusFilter,
    statusesParam,
    subtypeFilter,
    subtypes,
    unpaidRequiredOnly,
    debouncedSearch,
    searchParams,
  ]);

  const currentFilterConfig = useMemo<SavedSearchFilterConfig>(() => {
    const cfg: SavedSearchFilterConfig = {};
    if (statusFilter !== "all") cfg.status = [statusFilter];
    else if (statusesParam) cfg.status = statusesParam.split(",").filter(Boolean);
    if (subtypeFilter !== "all") cfg.permit_subtype_id = subtypeFilter;
    if (unpaidRequiredOnly) cfg.unpaid_required = true;
    if (debouncedSearch) cfg.search = debouncedSearch;
    return cfg;
  }, [
    statusFilter,
    statusesParam,
    subtypeFilter,
    unpaidRequiredOnly,
    debouncedSearch,
  ]);

  const handleSaveQueue = async (input: SavedSearchInput) => {
    await createSavedSearch(input);
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["dashboard", "permits"] }),
      qc.invalidateQueries({ queryKey: ["saved-searches", "permits"] }),
    ]);
    notify("success", `Saved queue "${input.name}".`);
  };

  if (!authUser) return null;

  const startRow = totalPermits === 0 ? 0 : offset + 1;
  const endRow = Math.min(offset + permits.length, totalPermits);

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
      <FilterChipsBar
        dashboardLabel="Permits Dashboard"
        onBackToDashboard={() => navigate("/permits")}
        chips={chips}
        onClearAll={clearAllFilters}
        onSaveSearch={
          activeTab === "permits" ? () => setSaveModalOpen(true) : undefined
        }
      />

      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            Municipal Permitting &amp; Licensing
          </h2>
          <p className="text-xs text-slate-500">
            Standalone geocoded permits (Mapbox X/Y), automated review tasks,
            licensed contractor compliance gates, and fee reconciliation.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setTab("permits")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                activeTab === "permits"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <FileText className="h-3.5 w-3.5" />
              Permits ({totalPermits})
            </button>
            <button
              type="button"
              onClick={() => setTab("parties")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                activeTab === "parties"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              Parties &amp; Licenses
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              if (activeTab === "parties") {
                void Promise.all([
                  refetchPeople(),
                  refetchLicenses(),
                  refetchPersonLicenses(),
                ]);
              } else {
                void loadPermits();
              }
            }}
            disabled={loading}
            className="ui-btn-secondary px-3 py-1.5 text-xs"
          >
            <RotateCcw
              className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
            />
            Refresh
          </button>

          {canManagePermits && activeTab === "permits" && (
            <button
              type="button"
              onClick={() => {
                setFormMode("create");
                setFormOpen(true);
              }}
              className="ui-btn-primary px-3 py-1.5 text-xs"
            >
              <Plus className="h-3.5 w-3.5" />
              New Permit
            </button>
          )}
        </div>
      </div>

      {activeTab === "parties" ? (
        <PartiesLicensesPanel
          people={people}
          licenses={licenses}
          personLicenses={personLicenses}
          canManage={canManagePermits}
          onRefresh={async () => {
            await Promise.all([
              refetchPeople(),
              refetchLicenses(),
              refetchPersonLicenses(),
            ]);
          }}
          onNotify={notify}
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[360px_1fr]">
          {/* Left: Server-Filtered Paginated Permit Directory */}
          <aside className="space-y-3">
            <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Search permit #, title, address..."
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pr-3 pl-8 text-xs text-slate-900 focus:border-sky-500 focus:bg-white focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusesParam(null);
                    setStatusFilter(e.target.value as PermitStatus | "all");
                    setOffset(0);
                  }}
                  className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700"
                >
                  <option value="all">All Statuses</option>
                  {Object.entries(PERMIT_STATUS_BADGE).map(([key, cfg]) => (
                    <option key={key} value={key}>
                      {cfg.label}
                    </option>
                  ))}
                </select>
                <select
                  value={subtypeFilter}
                  onChange={(e) => {
                    setSubtypeFilter(e.target.value);
                    setOffset(0);
                  }}
                  className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700"
                >
                  <option value="all">All Subtypes</option>
                  {subtypes.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="max-h-[65vh] space-y-2 overflow-y-auto pr-0.5">
              {permits.map((p) => {
                const badge = PERMIT_STATUS_BADGE[p.status];
                const isSelected = p.id === selectedPermitId;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setSelectedPermitId(p.id)}
                    className={`w-full rounded-xl border p-3 text-left transition ${
                      isSelected
                        ? "border-slate-900 bg-slate-900 text-white shadow-sm"
                        : "border-slate-200 bg-white text-slate-900 hover:border-slate-300"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-semibold">
                        {p.permit_number}
                      </span>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                          isSelected
                            ? "border-white/25 bg-white/15 text-white"
                            : badge.className
                        }`}
                      >
                        {badge.label}
                      </span>
                    </div>
                    <div className="mt-1 line-clamp-1 text-sm font-medium">
                      {p.title}
                    </div>
                    <div
                      className={`mt-1 text-[11px] ${
                        isSelected ? "text-slate-300" : "text-slate-500"
                      }`}
                    >
                      {p.permit_subtype_name}
                      {p.site_address ? ` · ${p.site_address}` : ""}
                    </div>
                    <div
                      className={`mt-2 flex items-center justify-between text-[11px] ${
                        isSelected ? "text-slate-300" : "text-slate-500"
                      }`}
                    >
                      <span>
                        Tasks: {p.completed_task_count}/{p.task_count}
                      </span>
                      <span>Bal: {formatCurrency(p.balance_due)}</span>
                    </div>
                  </button>
                );
              })}

              {!loading && permits.length === 0 && (
                <div className="rounded-xl border border-dashed border-slate-300 bg-white p-6 text-center text-xs text-slate-500">
                  No permits match the active filters.
                </div>
              )}
            </div>

            {totalPermits > PAGE_SIZE && (
              <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-600">
                <span>
                  {startRow}–{endRow} of {totalPermits}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={offset === 0 || loading}
                    onClick={() =>
                      setOffset((prev) => Math.max(0, prev - PAGE_SIZE))
                    }
                    className="rounded border border-slate-200 p-1 hover:bg-slate-50 disabled:opacity-40"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={offset + PAGE_SIZE >= totalPermits || loading}
                    onClick={() => setOffset((prev) => prev + PAGE_SIZE)}
                    className="rounded border border-slate-200 p-1 hover:bg-slate-50 disabled:opacity-40"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}
          </aside>

          {/* Right: Selected Permit Workspace */}
          <main className="min-w-0">
            {loadingDetail && !selectedPermit ? (
              <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
                Loading permit details...
              </div>
            ) : !selectedPermit ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
                Select a permit from the directory or create a new application.
              </div>
            ) : (
              <div className="space-y-5">
                <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-bold text-slate-900">
                          {selectedPermit.permit_number}
                        </span>
                        <span
                          className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                            PERMIT_STATUS_BADGE[selectedPermit.status].className
                          }`}
                        >
                          {PERMIT_STATUS_BADGE[selectedPermit.status].label}
                        </span>
                        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                          {selectedPermit.permit_type_name} ·{" "}
                          {selectedPermit.permit_subtype_name}
                        </span>
                      </div>
                      <h3 className="mt-2 text-lg font-semibold text-slate-900">
                        {selectedPermit.title}
                      </h3>
                      {selectedPermit.description && (
                        <p className="mt-1 text-xs leading-relaxed text-slate-600">
                          {selectedPermit.description}
                        </p>
                      )}
                    </div>

                    {canManagePermits && (
                      <div className="flex flex-wrap items-center gap-2">
                        {selectedPermit.status === "draft" && (
                          <button
                            type="button"
                            onClick={() =>
                              void handleTransitionStatus("submitted")
                            }
                            className="ui-btn-primary px-3 py-1.5 text-xs"
                          >
                            Submit Application
                          </button>
                        )}
                        {(selectedPermit.status === "approved" ||
                          selectedPermit.status === "in_review" ||
                          selectedPermit.status === "submitted") && (
                          <button
                            type="button"
                            onClick={() =>
                              void handleTransitionStatus("issued")
                            }
                            className="ui-btn-primary px-3 py-1.5 text-xs"
                          >
                            Issue Permit
                          </button>
                        )}
                        {selectedPermit.status === "issued" && (
                          <button
                            type="button"
                            onClick={() =>
                              void handleTransitionStatus("closed")
                            }
                            className="ui-btn-secondary px-3 py-1.5 text-xs"
                          >
                            Close Permit
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setFormMode("edit");
                            setFormOpen(true);
                          }}
                          className="ui-btn-secondary px-2.5 py-1.5 text-xs"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeletePermit()}
                          className="ui-btn-danger px-2.5 py-1.5 text-xs"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Delete
                        </button>
                      </div>
                    )}
                  </div>

                  {complianceError && (
                    <div className="mt-4 flex items-start gap-2 rounded-lg border border-rose-300 bg-rose-50 p-3 text-xs text-rose-800">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                      <div>
                        <div className="font-semibold">
                          Compliance Gate Blocked Issuance
                        </div>
                        <div className="mt-0.5">{complianceError}</div>
                      </div>
                    </div>
                  )}

                  <div className="ui-panel mt-4 grid gap-4 p-3.5 sm:grid-cols-2">
                    <div>
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--ui-ink-secondary)]">
                        <MapPin className="h-3.5 w-3.5 text-[var(--ui-accent-text)]" />
                        Geocoded Location (No Asset Required)
                      </div>
                      <div className="mt-1 text-xs text-[var(--ui-ink)]">
                        {selectedPermit.site_address ||
                          "No street address geocoded yet"}
                      </div>
                      {selectedPermit.longitude !== null &&
                      selectedPermit.latitude !== null ? (
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                          <span className="ui-badge-accent rounded px-2 py-0.5 text-[11px] tabular-nums">
                            X: {selectedPermit.longitude.toFixed(6)} · Y:{" "}
                            {selectedPermit.latitude.toFixed(6)}
                          </span>
                          <button
                            type="button"
                            onClick={handleShowTempGraphic}
                            className="ui-btn-primary px-2.5 py-1 text-[11px]"
                          >
                            <MapIcon className="h-3 w-3" />
                            View Temp Graphic on Map
                          </button>
                        </div>
                      ) : (
                        <div className="mt-1 text-[11px] text-[var(--ui-ink-muted)]">
                          Edit this permit to geocode coordinates via Mapbox.
                        </div>
                      )}
                    </div>

                    <div className="space-y-1 text-xs text-slate-600">
                      <div>
                        <span className="font-semibold text-slate-700">
                          Linked Asset:
                        </span>{" "}
                        {selectedPermit.asset_id ? (
                          <button
                            type="button"
                            onClick={() =>
                              navigate(`/map?assetId=${selectedPermit.asset_id}`)
                            }
                            className="font-medium text-sky-700 underline hover:text-sky-900"
                          >
                            {selectedPermit.asset_tag} ·{" "}
                            {selectedPermit.asset_name}
                          </button>
                        ) : (
                          <span>None (Standalone Permit)</span>
                        )}
                      </div>
                      <div>
                        <span className="font-semibold text-slate-700">
                          Metrics:
                        </span>{" "}
                        {selectedPermit.square_footage !== null
                          ? `${selectedPermit.square_footage.toLocaleString()} sq ft`
                          : "—"}
                        {" · "}
                        {selectedPermit.valuation !== null
                          ? `${formatCurrency(selectedPermit.valuation)} est. value`
                          : "—"}
                      </div>
                      <div>
                        <span className="font-semibold text-slate-700">
                          Dates:
                        </span>{" "}
                        Created {formatDateTime(selectedPermit.created_at)}
                        {selectedPermit.expires_at
                          ? ` · Expires ${formatDateTime(selectedPermit.expires_at)}`
                          : ""}
                      </div>
                    </div>
                  </div>
                </section>

                {/* Workflow Tasks */}
                <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                  <div className="mb-3 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <ClipboardList className="h-4 w-4 text-sky-600" />
                      <h4 className="text-sm font-semibold text-slate-900">
                        Workflow Review Tasks ({selectedPermit.tasks.length})
                      </h4>
                    </div>
                    <span className="text-xs text-slate-500">
                      Approving all blocking tasks auto-approves the permit
                    </span>
                  </div>

                  {selectedPermit.tasks.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500">
                      {selectedPermit.status === "draft"
                        ? "Submit this draft permit to instantiate workflow tasks and fee schedules."
                        : "No workflow tasks configured for this subtype."}
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {selectedPermit.tasks.map((task) => {
                        const tBadge = PERMIT_TASK_STATUS_BADGE[task.status];
                        const notesDraft =
                          task.id in editingTaskNotes
                            ? editingTaskNotes[task.id]
                            : (task.review_notes ?? "");
                        return (
                          <div
                            key={task.id}
                            className="rounded-lg border border-slate-200 bg-slate-50/70 p-3"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <span className="rounded bg-slate-200 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-slate-700">
                                  #{task.step_order}
                                </span>
                                <span className="text-sm font-semibold text-slate-900">
                                  {task.task_name}
                                </span>
                                {task.is_blocking && (
                                  <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                                    Blocking
                                  </span>
                                )}
                                {task.assigned_role_code && (
                                  <span className="text-[11px] text-slate-500">
                                    Role: {task.assigned_role_code}
                                  </span>
                                )}
                              </div>
                              <span
                                className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${tBadge.className}`}
                              >
                                {tBadge.label}
                              </span>
                            </div>

                            {canReviewPermits ? (
                              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                                <input
                                  type="text"
                                  value={notesDraft}
                                  onChange={(e) =>
                                    setEditingTaskNotes((prev) => ({
                                      ...prev,
                                      [task.id]: e.target.value,
                                    }))
                                  }
                                  placeholder="Review notes..."
                                  className="min-w-[200px] flex-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs"
                                />
                                <select
                                  value={task.status}
                                  disabled={busyTaskId === task.id}
                                  onChange={(e) =>
                                    void handleUpdateTaskStatus(
                                      task,
                                      e.target.value as PermitTaskStatus,
                                    )
                                  }
                                  className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-800"
                                >
                                  <option value="pending">Pending</option>
                                  <option value="in_progress">
                                    In Progress
                                  </option>
                                  <option value="approved">Approved</option>
                                  <option value="revisions_required">
                                    Revisions Required
                                  </option>
                                  <option value="waived">Waived</option>
                                </select>
                                <button
                                  type="button"
                                  disabled={busyTaskId === task.id}
                                  onClick={() =>
                                    void handleUpdateTaskStatus(
                                      task,
                                      "approved",
                                    )
                                  }
                                  className="ui-btn-primary px-2.5 py-1 text-xs"
                                >
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  Approve
                                </button>
                              </div>
                            ) : (
                              task.review_notes && (
                                <div className="mt-1.5 text-xs text-slate-600">
                                  Notes: {task.review_notes}
                                </div>
                              )
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>

                {/* Parties & Authorized Licenses */}
                <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Users className="h-4 w-4 text-indigo-600" />
                      <h4 className="text-sm font-semibold text-slate-900">
                        Permit Parties &amp; Cited Licenses (
                        {selectedPermit.people.length})
                      </h4>
                    </div>
                    <div className="flex gap-1.5 text-[11px]">
                      {selectedPermit.requires_licensed_contractor && (
                        <span className="rounded-full bg-amber-50 px-2 py-0.5 font-medium text-amber-800">
                          Requires Licensed Contractor
                        </span>
                      )}
                      {selectedPermit.requires_design_professional && (
                        <span className="rounded-full bg-amber-50 px-2 py-0.5 font-medium text-amber-800">
                          Requires Design Pro
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="space-y-2">
                    {selectedPermit.people.map((pp) => (
                      <div
                        key={pp.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs"
                      >
                        <div>
                          <span className="font-semibold text-slate-900">
                            {pp.display_name}
                          </span>{" "}
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-700">
                            {pp.party_role.replaceAll("_", " ")}
                          </span>
                          {pp.license_number && (
                            <span
                              className={`ml-2 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                                pp.license_currently_valid
                                  ? "bg-emerald-50 text-emerald-700"
                                  : "bg-rose-50 text-rose-700"
                              }`}
                            >
                              {pp.license_number} ({pp.license_type} ·{" "}
                              {pp.license_currently_valid ? "Valid" : "Invalid"}
                              )
                            </span>
                          )}
                        </div>
                        {canManagePermits && (
                          <button
                            type="button"
                            onClick={() => void handleRemoveParty(pp.id)}
                            className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>

                  {canManagePermits && people.length > 0 && (
                    <form
                      onSubmit={(e) => void handleAttachParty(e)}
                      className="mt-3 grid gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 sm:grid-cols-4"
                    >
                      <select
                        value={attachPersonId}
                        onChange={(e) => {
                          setAttachPersonId(e.target.value);
                          setAttachPersonLicenseId("");
                        }}
                        className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs"
                      >
                        {people.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.display_name}
                          </option>
                        ))}
                      </select>

                      <select
                        value={attachRole}
                        onChange={(e) =>
                          setAttachRole(e.target.value as PermitPartyRole)
                        }
                        className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs"
                      >
                        <option value="applicant">Applicant</option>
                        <option value="owner">Owner</option>
                        <option value="contractor">Contractor</option>
                        <option value="design_professional">
                          Design Professional
                        </option>
                      </select>

                      <select
                        value={attachPersonLicenseId}
                        onChange={(e) =>
                          setAttachPersonLicenseId(e.target.value)
                        }
                        className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs"
                      >
                        <option value="">No license cited</option>
                        {availableLicensesForAttachPerson.map((pl) => (
                          <option key={pl.id} value={pl.id}>
                            {pl.license_number} ({pl.holder_role})
                          </option>
                        ))}
                      </select>

                      <button
                        type="submit"
                        disabled={attachingParty}
                        className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                      >
                        {attachingParty ? "Adding..." : "Attach Party"}
                      </button>
                    </form>
                  )}
                </section>

                {/* Fees & Payments */}
                <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                  <div className="mb-3 flex items-center gap-2">
                    <DollarSign className="h-4 w-4 text-emerald-600" />
                    <h4 className="text-sm font-semibold text-slate-900">
                      Fees &amp; Payments (Dynamic Balance)
                    </h4>
                  </div>

                  <div className="ui-panel mb-4 grid grid-cols-2 divide-y divide-[var(--ui-border)] sm:grid-cols-4 sm:divide-x sm:divide-y-0">
                    <div className="p-3">
                      <div className="text-[11px] text-[var(--ui-ink-muted)]">
                        Assessed
                      </div>
                      <div className="text-sm font-semibold text-[var(--ui-ink)] tabular-nums">
                        {formatCurrency(selectedPermit.balance.total_assessed)}
                      </div>
                    </div>
                    <div className="p-3">
                      <div className="text-[11px] text-[var(--ui-ink-muted)]">
                        Paid
                      </div>
                      <div className="text-sm font-semibold text-[var(--ui-success)] tabular-nums">
                        {formatCurrency(selectedPermit.balance.total_paid)}
                      </div>
                    </div>
                    <div className="p-3">
                      <div className="text-[11px] text-[var(--ui-ink-muted)]">
                        Balance Due
                      </div>
                      <div className="text-sm font-semibold text-[var(--ui-danger)] tabular-nums">
                        {formatCurrency(selectedPermit.balance.balance_due)}
                      </div>
                    </div>
                    <div className="p-3">
                      <div className="text-[11px] text-[var(--ui-ink-muted)]">
                        Unpaid Req. Fees
                      </div>
                      <div className="text-sm font-semibold text-[var(--ui-ink)] tabular-nums">
                        {selectedPermit.balance.unpaid_required_count}
                      </div>
                    </div>
                  </div>

                  <div className="grid gap-5 md:grid-cols-2">
                    <div className="space-y-2">
                      <div className="text-xs font-semibold text-slate-700">
                        Assessed Fees ({selectedPermit.fees.length})
                      </div>
                      {selectedPermit.fees.map((fee) => (
                        <div
                          key={fee.id}
                          className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs"
                        >
                          <div>
                            <div className="font-medium text-slate-900">
                              {fee.description}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {fee.is_required ? "Required" : "Optional"} ·{" "}
                              <span className="uppercase">{fee.status}</span>
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-slate-900">
                              {formatCurrency(fee.amount_assessed)}
                            </span>
                            {canManageFees && fee.status === "unpaid" && (
                              <button
                                type="button"
                                onClick={() => void handleWaiveFee(fee.id)}
                                className="rounded border border-slate-200 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 hover:bg-slate-100"
                              >
                                Waive
                              </button>
                            )}
                          </div>
                        </div>
                      ))}

                      {canManageFees && (
                        <form
                          onSubmit={(e) => void handleAddFee(e)}
                          className="flex flex-wrap gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5"
                        >
                          <input
                            type="text"
                            required
                            value={feeDesc}
                            onChange={(e) => setFeeDesc(e.target.value)}
                            placeholder="Fee description"
                            className="min-w-[140px] flex-1 rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                          />
                          <input
                            type="number"
                            required
                            min={0}
                            step="0.01"
                            value={feeAmount}
                            onChange={(e) => setFeeAmount(e.target.value)}
                            placeholder="$0.00"
                            className="w-24 rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                          />
                          <label className="flex items-center gap-1 text-[11px] text-slate-700">
                            <input
                              type="checkbox"
                              checked={feeRequired}
                              onChange={(e) => setFeeRequired(e.target.checked)}
                            />
                            Req.
                          </label>
                          <button
                            type="submit"
                            disabled={addingFee}
                            className="rounded bg-slate-900 px-2.5 py-1 text-xs font-semibold text-white"
                          >
                            Add Fee
                          </button>
                        </form>
                      )}
                    </div>

                    <div className="space-y-2">
                      <div className="text-xs font-semibold text-slate-700">
                        Payments ({selectedPermit.payments.length})
                      </div>
                      {selectedPermit.payments.map((pay) => (
                        <div
                          key={pay.id}
                          className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs"
                        >
                          <div>
                            <div className="font-semibold text-emerald-700">
                              {formatCurrency(pay.amount_paid)} ·{" "}
                              <span className="uppercase">
                                {pay.payment_method}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {formatDateTime(pay.paid_at)}
                              {pay.reference_number
                                ? ` · Ref: ${pay.reference_number}`
                                : ""}
                            </div>
                          </div>
                          {canProcessPayments && (
                            <button
                              type="button"
                              onClick={() => void handleDeletePayment(pay.id)}
                              className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                              title="Void payment"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      ))}

                      {canProcessPayments && (
                        <form
                          onSubmit={(e) => void handleRecordPayment(e)}
                          className="flex flex-wrap gap-2 rounded-lg border border-emerald-200 bg-emerald-50/40 p-2.5"
                        >
                          <input
                            type="number"
                            required
                            min="0.01"
                            step="0.01"
                            value={paymentAmount}
                            onChange={(e) => setPaymentAmount(e.target.value)}
                            placeholder="Amount"
                            className="w-24 rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                          />
                          <select
                            value={paymentMethod}
                            onChange={(e) =>
                              setPaymentMethod(e.target.value as PaymentMethod)
                            }
                            className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                          >
                            <option value="check">Check</option>
                            <option value="card">Card</option>
                            <option value="ach">ACH</option>
                            <option value="cash">Cash</option>
                            <option value="online">Online</option>
                          </select>
                          <input
                            type="text"
                            value={paymentRef}
                            onChange={(e) => setPaymentRef(e.target.value)}
                            placeholder="Ref #"
                            className="min-w-[100px] flex-1 rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                          />
                          <button
                            type="submit"
                            disabled={recordingPayment}
                            className="ui-btn-primary px-2.5 py-1 text-xs"
                          >
                            <CreditCard className="h-3 w-3" />
                            Record Payment
                          </button>
                        </form>
                      )}
                    </div>
                  </div>
                </section>
              </div>
            )}
          </main>
        </div>
      )}

      <PermitFormModal
        open={formOpen}
        mode={formMode}
        initialPermit={formMode === "edit" ? selectedPermit : null}
        subtypes={subtypes}
        assets={assetLookup}
        onClose={() => setFormOpen(false)}
        onSave={handleSavePermitModal}
      />

      <SaveSearchModal
        open={saveModalOpen}
        module="permits"
        entityType="permits"
        filterConfig={currentFilterConfig}
        canPublishShared={canPublishShared}
        onClose={() => setSaveModalOpen(false)}
        onSave={handleSaveQueue}
      />
    </div>
  );
}
