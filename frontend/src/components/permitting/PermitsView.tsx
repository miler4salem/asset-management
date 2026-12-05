import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  CheckCircle2,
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
import { fetchAssetsList } from "../../api/gis";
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
import type { AuthUser } from "../../types/admin";
import type { AssetSummary, TemporaryPermitGraphic } from "../../types/gis";
import type {
  License,
  PaymentMethod,
  PermitCreateInput,
  PermitDetail,
  PermitPartyRole,
  PermitStatus,
  PermitSubtype,
  PermitSummary,
  PermitTask,
  PermitTaskStatus,
  PermitUpdateInput,
  Person,
  PersonLicense,
} from "../../types/permitting";
import {
  PERMIT_STATUS_BADGE,
  PERMIT_TASK_STATUS_BADGE,
  formatCurrency,
  formatDateTime,
} from "../../utils/format";
import { PartiesLicensesPanel } from "./PartiesLicensesPanel";
import { PermitFormModal } from "./PermitFormModal";

export interface PermitNavigationTarget {
  permitId: string;
  nonce: number;
}

interface PermitsViewProps {
  currentUser: AuthUser;
  navigationTarget?: PermitNavigationTarget | null;
  onLocatePermitOnMap: (graphic: TemporaryPermitGraphic) => void;
  onLocateAssetOnMap: (assetId: string) => void;
  onNotify: (kind: "success" | "error", text: string) => void;
}

type PermitsTab = "permits" | "parties";

export function PermitsView({
  currentUser,
  navigationTarget = null,
  onLocatePermitOnMap,
  onLocateAssetOnMap,
  onNotify,
}: PermitsViewProps) {
  const canManagePermits = currentUser.permissions.includes("permits:manage");
  const canReviewPermits =
    currentUser.permissions.includes("permits:review") || canManagePermits;
  const canProcessPayments =
    currentUser.permissions.includes("permits:payments");
  const canManageFees = canProcessPayments || canManagePermits;

  const [activeTab, setActiveTab] = useState<PermitsTab>("permits");
  const [loading, setLoading] = useState(true);
  const [permits, setPermits] = useState<PermitSummary[]>([]);
  const [subtypes, setSubtypes] = useState<PermitSubtype[]>([]);
  const [assets, setAssets] = useState<AssetSummary[]>([]);
  const [people, setPeople] = useState<Person[]>([]);
  const [licenses, setLicenses] = useState<License[]>([]);
  const [personLicenses, setPersonLicenses] = useState<PersonLicense[]>([]);

  // Filters
  const [searchInput, setSearchInput] = useState("");
  const [statusFilter, setStatusFilter] = useState<PermitStatus | "all">("all");
  const [subtypeFilter, setSubtypeFilter] = useState<string>("all");

  // Selection & Detail
  const [selectedPermitId, setSelectedPermitId] = useState<string | null>(null);
  const [selectedPermit, setSelectedPermit] = useState<PermitDetail | null>(
    null,
  );
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [complianceError, setComplianceError] = useState<string | null>(null);

  // Create/Edit Modal
  const [formOpen, setFormOpen] = useState(false);
  const [formMode, setFormMode] = useState<"create" | "edit">("create");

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

  const loadWorkspaceData = useCallback(async () => {
    setLoading(true);
    try {
      const [permitsRes, subtypesRes, assetsRes, peopleRes, licRes, plRes] =
        await Promise.all([
          fetchPermitsList({ limit: 200 }),
          fetchPermitSubtypes({ activeOnly: false }),
          fetchAssetsList({ limit: 200 }),
          fetchPeople(),
          fetchLicenses(),
          fetchPersonLicenses(),
        ]);
      setPermits(permitsRes.items);
      setSubtypes(subtypesRes);
      setAssets(assetsRes.items);
      setPeople(peopleRes);
      setLicenses(licRes);
      setPersonLicenses(plRes);

      if (peopleRes.length > 0 && !attachPersonId) {
        setAttachPersonId(peopleRes[0].id);
      }
      if (!selectedPermitId && permitsRes.items.length > 0) {
        setSelectedPermitId(permitsRes.items[0].id);
      }
    } catch (error) {
      onNotify(
        "error",
        error instanceof Error
          ? error.message
          : "Could not load permitting workspace (ensure SQL 07-10 scripts are applied).",
      );
    } finally {
      setLoading(false);
    }
  }, [attachPersonId, onNotify, selectedPermitId]);

  useEffect(() => {
    void loadWorkspaceData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
        onNotify(
          "error",
          error instanceof Error
            ? error.message
            : "Failed to load permit details.",
        );
      } finally {
        setLoadingDetail(false);
      }
    },
    [onNotify],
  );

  useEffect(() => {
    if (!selectedPermitId) {
      setSelectedPermit(null);
      return;
    }
    void loadPermitDetail(selectedPermitId);
  }, [selectedPermitId, loadPermitDetail]);

  useEffect(() => {
    if (!navigationTarget) return;
    setActiveTab("permits");
    setSelectedPermitId(navigationTarget.permitId);
  }, [navigationTarget]);

  const filteredPermits = useMemo(() => {
    const q = searchInput.trim().toLowerCase();
    return permits.filter((p) => {
      if (statusFilter !== "all" && p.status !== statusFilter) return false;
      if (subtypeFilter !== "all" && p.permit_subtype_id !== subtypeFilter) {
        return false;
      }
      if (!q) return true;
      return (
        p.permit_number.toLowerCase().includes(q) ||
        p.title.toLowerCase().includes(q) ||
        (p.site_address ?? "").toLowerCase().includes(q) ||
        p.permit_subtype_name.toLowerCase().includes(q)
      );
    });
  }, [permits, searchInput, statusFilter, subtypeFilter]);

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
    const listRes = await fetchPermitsList({ limit: 200 });
    setPermits(listRes.items);
  };

  const handleSavePermitModal = async (
    input: PermitCreateInput | PermitUpdateInput,
  ) => {
    if (formMode === "create") {
      const created = await createPermit(input as PermitCreateInput);
      await syncUpdatedPermit(created);
      onNotify("success", `Created permit ${created.permit_number}.`);
    } else if (selectedPermit) {
      const updated = await updatePermit(
        selectedPermit.id,
        input as PermitUpdateInput,
      );
      await syncUpdatedPermit(updated);
      onNotify("success", `Updated permit ${updated.permit_number}.`);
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
      onNotify(
        "success",
        `Permit ${updated.permit_number} moved to ${updated.status.replaceAll("_", " ")}.`,
      );
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Status update failed.";
      setComplianceError(message);
      onNotify("error", message);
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
      const listRes = await fetchPermitsList({ limit: 200 });
      setPermits(listRes.items);
      setSelectedPermitId(listRes.items[0]?.id ?? null);
      onNotify("success", "Permit deleted.");
    } catch (error) {
      onNotify(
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
      onNotify("success", "Attached party to permit.");
    } catch (error) {
      onNotify(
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
      onNotify("success", "Removed party from permit.");
    } catch (error) {
      onNotify(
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
      onNotify("success", `Updated task "${task.task_name}".`);
    } catch (error) {
      onNotify(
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
      onNotify("success", "Added fee line item.");
    } catch (error) {
      onNotify(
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
      onNotify("success", "Fee waived.");
    } catch (error) {
      onNotify(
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
      onNotify("error", "Payment amount must be greater than zero.");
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
      onNotify(
        "success",
        `Recorded ${formatCurrency(amount)} payment and reconciled permit fees.`,
      );
    } catch (error) {
      onNotify(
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
      onNotify("success", "Payment voided and fees recalculated.");
    } catch (error) {
      onNotify(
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
    onLocatePermitOnMap({
      id: selectedPermit.id,
      permit_number: selectedPermit.permit_number,
      title: selectedPermit.title,
      status: selectedPermit.status,
      site_address: selectedPermit.site_address,
      permit_subtype_name: selectedPermit.permit_subtype_name,
      longitude: selectedPermit.longitude,
      latitude: selectedPermit.latitude,
    });
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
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
              onClick={() => setActiveTab("permits")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                activeTab === "permits"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <FileText className="h-3.5 w-3.5" />
              Permits ({permits.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("parties")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                activeTab === "parties"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              Parties &amp; Licenses ({people.length})
            </button>
          </div>

          <button
            type="button"
            onClick={() => void loadWorkspaceData()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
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
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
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
          onRefresh={loadWorkspaceData}
          onNotify={onNotify}
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[360px_1fr]">
          {/* Left: Searchable Permit Directory */}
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
                  onChange={(e) =>
                    setStatusFilter(e.target.value as PermitStatus | "all")
                  }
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
                  onChange={(e) => setSubtypeFilter(e.target.value)}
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

            <div className="max-h-[70vh] space-y-2 overflow-y-auto pr-0.5">
              {filteredPermits.map((p) => {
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

              {!loading && filteredPermits.length === 0 && (
                <div className="rounded-xl border border-dashed border-slate-300 bg-white p-6 text-center text-xs text-slate-500">
                  No permits match the active filters.
                </div>
              )}
            </div>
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
                {/* Summary Header */}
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
                            className="rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-700"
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
                            className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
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
                            className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-900"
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
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeletePermit()}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100"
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

                  {/* Site Geocoding + Optional Asset Link */}
                  <div className="mt-4 grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 sm:grid-cols-2">
                    <div>
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                        <MapPin className="h-3.5 w-3.5 text-purple-600" />
                        Geocoded Location (No Asset Required)
                      </div>
                      <div className="mt-1 text-xs text-slate-800">
                        {selectedPermit.site_address ||
                          "No street address geocoded yet"}
                      </div>
                      {selectedPermit.longitude !== null &&
                      selectedPermit.latitude !== null ? (
                        <div className="mt-1.5 flex flex-wrap items-center gap-2">
                          <span className="rounded bg-purple-100 px-2 py-0.5 font-mono text-[11px] text-purple-900">
                            X: {selectedPermit.longitude.toFixed(6)} · Y:{" "}
                            {selectedPermit.latitude.toFixed(6)}
                          </span>
                          <button
                            type="button"
                            onClick={handleShowTempGraphic}
                            className="inline-flex items-center gap-1 rounded-md bg-purple-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-purple-800"
                          >
                            <MapIcon className="h-3 w-3" />
                            View Temp Graphic on Map
                          </button>
                        </div>
                      ) : (
                        <div className="mt-1 text-[11px] text-slate-500">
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
                              onLocateAssetOnMap(selectedPermit.asset_id!)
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
                                  className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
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

                  <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                      <div className="text-[11px] text-slate-500">Assessed</div>
                      <div className="text-sm font-semibold text-slate-900">
                        {formatCurrency(selectedPermit.balance.total_assessed)}
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                      <div className="text-[11px] text-slate-500">Paid</div>
                      <div className="text-sm font-semibold text-emerald-700">
                        {formatCurrency(selectedPermit.balance.total_paid)}
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                      <div className="text-[11px] text-slate-500">
                        Balance Due
                      </div>
                      <div className="text-sm font-semibold text-rose-700">
                        {formatCurrency(selectedPermit.balance.balance_due)}
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                      <div className="text-[11px] text-slate-500">
                        Unpaid Req. Fees
                      </div>
                      <div className="text-sm font-semibold text-slate-900">
                        {selectedPermit.balance.unpaid_required_count}
                      </div>
                    </div>
                  </div>

                  <div className="grid gap-5 md:grid-cols-2">
                    {/* Fees List */}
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

                    {/* Payments List */}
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
                            className="inline-flex items-center gap-1 rounded bg-emerald-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-800"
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
        assets={assets}
        onClose={() => setFormOpen(false)}
        onSave={handleSavePermitModal}
      />
    </div>
  );
}
