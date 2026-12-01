import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  Archive,
  ArchiveRestore,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Pause,
  Pencil,
  Play,
  Plus,
  Tag,
  Trash2,
  Wrench,
  X,
} from "lucide-react";
import {
  createResultCode,
  createSchedule,
  deleteResultCode,
  deleteSchedule,
  fetchResultCodes,
  fetchSchedules,
  runDueSchedules,
  runScheduleNow,
  updateResultCode,
  updateSchedule,
} from "../../api/gis";
import type { AssetType } from "../../types/admin";
import type {
  InspectionResultCode,
  MaintenanceSchedule,
  ScheduleTaskType,
  WorkOrderPriority,
} from "../../types/gis";
import { formatDateTime, slugifyCode } from "../../utils/format";

type AutomationTab = "schedules" | "result-codes";

const COLOR_PRESETS = [
  "#10b981",
  "#0ea5e9",
  "#f59e0b",
  "#f97316",
  "#ef4444",
  "#6366f1",
  "#64748b",
];

const INTERVAL_PRESETS = [
  { label: "30 days (Monthly)", days: 30 },
  { label: "90 days (Quarterly)", days: 90 },
  { label: "180 days (Semi-Annual)", days: 180 },
  { label: "365 days (Annual)", days: 365 },
];

interface AutomationPanelProps {
  assetTypes: AssetType[];
  canManage: boolean;
  onNotify: (kind: "success" | "error", text: string) => void;
}

export function AutomationPanel({
  assetTypes,
  canManage,
  onNotify,
}: AutomationPanelProps) {
  const [activeTab, setActiveTab] = useState<AutomationTab>("schedules");
  const [loading, setLoading] = useState(true);
  const [schedules, setSchedules] = useState<MaintenanceSchedule[]>([]);
  const [resultCodes, setResultCodes] = useState<InspectionResultCode[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [runningDue, setRunningDue] = useState(false);

  // Schedule Modal State
  const [schedModalOpen, setSchedModalOpen] = useState(false);
  const [editingSchedule, setEditingSchedule] =
    useState<MaintenanceSchedule | null>(null);
  const [schedName, setSchedName] = useState("");
  const [schedAssetTypeId, setSchedAssetTypeId] = useState("");
  const [schedTaskType, setSchedTaskType] =
    useState<ScheduleTaskType>("inspection");
  const [schedIntervalDays, setSchedIntervalDays] = useState("90");
  const [schedNextRunDate, setSchedNextRunDate] = useState("");
  const [schedDefaultTitle, setSchedDefaultTitle] = useState("");
  const [schedDefaultPriority, setSchedDefaultPriority] =
    useState<WorkOrderPriority>("medium");
  const [schedDefaultInspector, setSchedDefaultInspector] = useState("");
  const [schedDefaultNotes, setSchedDefaultNotes] = useState("");
  const [schedIsActive, setSchedIsActive] = useState(true);
  const [schedError, setSchedError] = useState<string | null>(null);
  const [savingSched, setSavingSched] = useState(false);

  // Result Code Modal State
  const [rcModalOpen, setRcModalOpen] = useState(false);
  const [editingCode, setEditingCode] = useState<InspectionResultCode | null>(
    null,
  );
  const [rcLabel, setRcLabel] = useState("");
  const [rcCode, setRcCode] = useState("");
  const [rcCodeManual, setRcCodeManual] = useState(false);
  const [rcDescription, setRcDescription] = useState("");
  const [rcColor, setRcColor] = useState("#f59e0b");
  const [rcAutoCreate, setRcAutoCreate] = useState(true);
  const [rcFollowupDays, setRcFollowupDays] = useState("30");
  const [rcFollowupNotes, setRcFollowupNotes] = useState("");
  const [rcIsActive, setRcIsActive] = useState(true);
  const [rcError, setRcError] = useState<string | null>(null);
  const [savingRc, setSavingRc] = useState(false);

  const loadAutomationData = useCallback(async () => {
    setLoading(true);
    try {
      const [schedItems, rcItems] = await Promise.all([
        fetchSchedules(true),
        fetchResultCodes(true),
      ]);
      setSchedules(schedItems);
      setResultCodes(rcItems);
    } catch (error) {
      onNotify(
        "error",
        error instanceof Error
          ? error.message
          : "Failed to load automation settings.",
      );
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadAutomationData();
  }, [loadAutomationData]);

  const activeAssetTypes = assetTypes.filter((t) => t.is_active);
  const todayIso = new Date().toISOString().slice(0, 10);

  // -------------------------------------------------------------------------
  // Schedule Handlers
  // -------------------------------------------------------------------------

  const openCreateSchedule = () => {
    setEditingSchedule(null);
    setSchedError(null);
    setSchedName("");
    setSchedAssetTypeId(activeAssetTypes[0]?.id ?? assetTypes[0]?.id ?? "");
    setSchedTaskType("inspection");
    setSchedIntervalDays("90");
    setSchedNextRunDate(todayIso);
    setSchedDefaultTitle("");
    setSchedDefaultPriority("medium");
    setSchedDefaultInspector("");
    setSchedDefaultNotes("");
    setSchedIsActive(true);
    setSchedModalOpen(true);
  };

  const openEditSchedule = (item: MaintenanceSchedule) => {
    setEditingSchedule(item);
    setSchedError(null);
    setSchedName(item.name);
    setSchedAssetTypeId(item.asset_type_id);
    setSchedTaskType(item.task_type);
    setSchedIntervalDays(String(item.interval_days));
    setSchedNextRunDate(item.next_run_date);
    setSchedDefaultTitle(item.default_title ?? "");
    setSchedDefaultPriority(item.default_priority);
    setSchedDefaultInspector(item.default_inspector_name ?? "");
    setSchedDefaultNotes(item.default_notes ?? "");
    setSchedIsActive(item.is_active);
    setSchedModalOpen(true);
  };

  const handleSaveSchedule = async (event: FormEvent) => {
    event.preventDefault();
    setSchedError(null);

    if (!schedName.trim()) {
      setSchedError("Schedule name is required.");
      return;
    }
    if (!schedAssetTypeId) {
      setSchedError("Please select an asset type.");
      return;
    }
    const interval = Number(schedIntervalDays);
    if (!Number.isInteger(interval) || interval < 1 || interval > 3650) {
      setSchedError("Interval must be between 1 and 3650 days.");
      return;
    }

    setSavingSched(true);
    try {
      const payload = {
        name: schedName.trim(),
        asset_type_id: schedAssetTypeId,
        task_type: schedTaskType,
        interval_days: interval,
        next_run_date: schedNextRunDate || null,
        default_title:
          schedTaskType === "work_order"
            ? schedDefaultTitle.trim() || null
            : null,
        default_priority: schedDefaultPriority,
        default_inspector_name:
          schedTaskType === "inspection"
            ? schedDefaultInspector.trim() || null
            : null,
        default_notes: schedDefaultNotes.trim() || null,
        is_active: schedIsActive,
      };
      if (editingSchedule) {
        const updated = await updateSchedule(editingSchedule.id, payload);
        setSchedules((prev) =>
          prev.map((s) => (s.id === updated.id ? updated : s)),
        );
        onNotify("success", `Updated schedule "${updated.name}".`);
      } else {
        const created = await createSchedule(payload);
        setSchedules((prev) => [...prev, created]);
        onNotify("success", `Created schedule "${created.name}".`);
      }
      setSchedModalOpen(false);
    } catch (err) {
      setSchedError(
        err instanceof Error ? err.message : "Failed to save schedule.",
      );
    } finally {
      setSavingSched(false);
    }
  };

  const handleToggleScheduleActive = async (item: MaintenanceSchedule) => {
    setBusyId(item.id);
    try {
      const updated = await updateSchedule(item.id, {
        is_active: !item.is_active,
      });
      setSchedules((prev) =>
        prev.map((s) => (s.id === updated.id ? updated : s)),
      );
      onNotify(
        "success",
        `${updated.is_active ? "Activated" : "Paused"} schedule "${updated.name}".`,
      );
    } catch (error) {
      onNotify(
        "error",
        error instanceof Error ? error.message : "Failed to update schedule.",
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleRunScheduleNow = async (item: MaintenanceSchedule) => {
    setBusyId(item.id);
    try {
      const summary = await runScheduleNow(item.id);
      await loadAutomationData();
      const createdTotal =
        summary.inspections_created + summary.work_orders_created;
      onNotify(
        "success",
        createdTotal > 0
          ? `Executed "${item.name}": created ${summary.inspections_created} inspection(s) and ${summary.work_orders_created} work order(s).`
          : `"${item.name}" ran — all eligible assets already have open/scheduled tasks (${summary.skipped_existing} skipped).`,
      );
    } catch (error) {
      onNotify(
        "error",
        error instanceof Error ? error.message : "Failed to run schedule.",
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleRunDue = async () => {
    setRunningDue(true);
    try {
      const summary = await runDueSchedules();
      await loadAutomationData();
      if (summary.schedules_processed === 0) {
        onNotify("success", "No active schedules are currently due.");
      } else {
        onNotify(
          "success",
          `Processed ${summary.schedules_processed} due schedule(s): created ${summary.inspections_created} inspection(s) and ${summary.work_orders_created} work order(s).`,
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
      setRunningDue(false);
    }
  };

  const handleDeleteSchedule = async (item: MaintenanceSchedule) => {
    if (
      !window.confirm(
        `Delete schedule "${item.name}"? Existing generated inspections and work orders will remain.`,
      )
    ) {
      return;
    }
    setBusyId(item.id);
    try {
      await deleteSchedule(item.id);
      setSchedules((prev) => prev.filter((s) => s.id !== item.id));
      onNotify("success", "Schedule deleted.");
    } catch (error) {
      onNotify(
        "error",
        error instanceof Error ? error.message : "Failed to delete schedule.",
      );
    } finally {
      setBusyId(null);
    }
  };

  // -------------------------------------------------------------------------
  // Result Code Handlers
  // -------------------------------------------------------------------------

  const openCreateResultCode = () => {
    setEditingCode(null);
    setRcError(null);
    setRcLabel("");
    setRcCode("");
    setRcCodeManual(false);
    setRcDescription("");
    setRcColor("#f59e0b");
    setRcAutoCreate(true);
    setRcFollowupDays("30");
    setRcFollowupNotes("");
    setRcIsActive(true);
    setRcModalOpen(true);
  };

  const openEditResultCode = (item: InspectionResultCode) => {
    setEditingCode(item);
    setRcError(null);
    setRcLabel(item.label);
    setRcCode(item.code);
    setRcCodeManual(true);
    setRcDescription(item.description ?? "");
    setRcColor(item.color);
    setRcAutoCreate(item.auto_create_inspection);
    setRcFollowupDays(
      item.followup_interval_days !== null
        ? String(item.followup_interval_days)
        : "30",
    );
    setRcFollowupNotes(item.followup_notes ?? "");
    setRcIsActive(item.is_active);
    setRcModalOpen(true);
  };

  const handleSaveResultCode = async (event: FormEvent) => {
    event.preventDefault();
    setRcError(null);

    const trimmedLabel = rcLabel.trim();
    const normalizedCode = slugifyCode(rcCode);
    if (!trimmedLabel) {
      setRcError("Label is required.");
      return;
    }
    if (!normalizedCode) {
      setRcError("Code is required.");
      return;
    }
    if (!/^#[0-9A-Fa-f]{6}$/.test(rcColor.trim())) {
      setRcError("Color must be a 6-digit hex code.");
      return;
    }

    let daysNum: number | null = null;
    if (rcAutoCreate) {
      daysNum = Number(rcFollowupDays);
      if (!Number.isInteger(daysNum) || daysNum < 1 || daysNum > 3650) {
        setRcError("Follow-up interval must be between 1 and 3650 days.");
        return;
      }
    }

    setSavingRc(true);
    try {
      const payload = {
        code: normalizedCode,
        label: trimmedLabel,
        description: rcDescription.trim() || null,
        color: rcColor.trim().toLowerCase(),
        auto_create_inspection: rcAutoCreate,
        followup_interval_days: rcAutoCreate ? daysNum : null,
        followup_notes: rcAutoCreate ? rcFollowupNotes.trim() || null : null,
        is_active: rcIsActive,
      };
      if (editingCode) {
        const updated = await updateResultCode(editingCode.id, payload);
        setResultCodes((prev) =>
          prev.map((c) => (c.id === updated.id ? updated : c)),
        );
        onNotify("success", `Updated result code "${updated.label}".`);
      } else {
        const created = await createResultCode(payload);
        setResultCodes((prev) => [...prev, created]);
        onNotify("success", `Created result code "${created.label}".`);
      }
      setRcModalOpen(false);
    } catch (err) {
      setRcError(
        err instanceof Error ? err.message : "Failed to save result code.",
      );
    } finally {
      setSavingRc(false);
    }
  };

  const handleToggleResultCodeActive = async (item: InspectionResultCode) => {
    setBusyId(item.id);
    try {
      const updated = await updateResultCode(item.id, {
        is_active: !item.is_active,
      });
      setResultCodes((prev) =>
        prev.map((c) => (c.id === updated.id ? updated : c)),
      );
      onNotify(
        "success",
        `${updated.is_active ? "Restored" : "Archived"} result code "${updated.label}".`,
      );
    } catch (error) {
      onNotify(
        "error",
        error instanceof Error ? error.message : "Failed to update result code.",
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteResultCode = async (item: InspectionResultCode) => {
    if (
      !window.confirm(
        `Delete result code "${item.label}" (${item.code})? Historical inspections will keep their notes and scores.`,
      )
    ) {
      return;
    }
    setBusyId(item.id);
    try {
      await deleteResultCode(item.id);
      setResultCodes((prev) => prev.filter((c) => c.id !== item.id));
      onNotify("success", "Result code deleted.");
    } catch (error) {
      onNotify(
        "error",
        error instanceof Error ? error.message : "Failed to delete result code.",
      );
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-6 py-5">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            Automation &amp; Schedules
          </h2>
          <p className="text-sm text-slate-600">
            Configure recurring asset-type inspection/work-order schedules and
            result codes that automatically queue follow-up inspections.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeTab === "schedules" && (
            <>
              <button
                type="button"
                disabled={runningDue}
                onClick={() => void handleRunDue()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5 text-sky-600" />
                {runningDue ? "Running Due..." : "Run Due Schedules"}
              </button>
              {canManage && (
                <button
                  type="button"
                  onClick={openCreateSchedule}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-slate-800"
                >
                  <Plus className="h-4 w-4" />
                  New Schedule
                </button>
              )}
            </>
          )}

          {activeTab === "result-codes" && canManage && (
            <button
              type="button"
              onClick={openCreateResultCode}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-slate-800"
            >
              <Plus className="h-4 w-4" />
              New Result Code
            </button>
          )}
        </div>
      </div>

      {/* Sub-Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/60 px-6 py-3">
        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
          <button
            type="button"
            onClick={() => setActiveTab("schedules")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
              activeTab === "schedules"
                ? "bg-slate-900 text-white"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <CalendarClock className="h-3.5 w-3.5" />
            Recurring Schedules ({schedules.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("result-codes")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
              activeTab === "result-codes"
                ? "bg-slate-900 text-white"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Tag className="h-3.5 w-3.5" />
            Inspection Result Codes ({resultCodes.length})
          </button>
        </div>

        {!canManage && (
          <span className="rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-600">
            Read-only
          </span>
        )}
      </div>

      {loading ? (
        <div className="p-8 text-center text-sm text-slate-500">
          Loading automation configuration...
        </div>
      ) : activeTab === "schedules" ? (
        schedules.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No recurring maintenance schedules defined yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-semibold tracking-wide text-slate-500 uppercase">
                  <th className="px-6 py-3">Schedule</th>
                  <th className="px-4 py-3">Asset Type</th>
                  <th className="px-4 py-3">Generates</th>
                  <th className="px-4 py-3">Cadence &amp; Next Run</th>
                  <th className="px-4 py-3">Status</th>
                  {canManage && (
                    <th className="px-6 py-3 text-right">Actions</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {schedules.map((sched) => {
                  const isBusy = busyId === sched.id;
                  const isDue = sched.is_active && sched.next_run_date <= todayIso;
                  return (
                    <tr key={sched.id} className="hover:bg-slate-50/70">
                      <td className="px-6 py-4">
                        <div className="font-medium text-slate-900">
                          {sched.name}
                        </div>
                        <div className="mt-0.5 text-xs text-slate-500">
                          Applies to {sched.eligible_asset_count} active/repair
                          asset(s)
                          {sched.last_run_at
                            ? ` · Last run: ${formatDateTime(sched.last_run_at)}`
                            : ""}
                        </div>
                      </td>
                      <td className="px-4 py-4">
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-xs font-medium text-slate-700">
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{ backgroundColor: sched.asset_type_color }}
                          />
                          {sched.asset_type_label}
                        </span>
                      </td>
                      <td className="px-4 py-4">
                        <span
                          className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium ${
                            sched.task_type === "inspection"
                              ? "bg-sky-50 text-sky-800"
                              : "bg-amber-50 text-amber-800"
                          }`}
                        >
                          {sched.task_type === "inspection" ? (
                            <>
                              <ClipboardCheck className="h-3.5 w-3.5" />
                              Inspection
                            </>
                          ) : (
                            <>
                              <Wrench className="h-3.5 w-3.5" />
                              Work Order ({sched.default_priority})
                            </>
                          )}
                        </span>
                      </td>
                      <td className="px-4 py-4 text-xs">
                        <div className="font-medium text-slate-800">
                          Every {sched.interval_days} day
                          {sched.interval_days === 1 ? "" : "s"}
                        </div>
                        <div
                          className={
                            isDue
                              ? "font-semibold text-rose-700"
                              : "text-slate-500"
                          }
                        >
                          Next: {sched.next_run_date}
                          {isDue ? " (Due)" : ""}
                        </div>
                      </td>
                      <td className="px-4 py-4">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${
                            sched.is_active
                              ? "bg-emerald-50 text-emerald-700"
                              : "bg-slate-100 text-slate-600"
                          }`}
                        >
                          {sched.is_active ? "Active" : "Paused"}
                        </span>
                      </td>
                      {canManage && (
                        <td className="px-6 py-4">
                          <div className="flex items-center justify-end gap-1">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleRunScheduleNow(sched)}
                              title="Run schedule now across matching assets"
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                            >
                              <Play className="h-3 w-3 text-sky-600" />
                              Run Now
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => openEditSchedule(sched)}
                              title="Edit schedule"
                              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                            >
                              <Pencil className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                void handleToggleScheduleActive(sched)
                              }
                              title={
                                sched.is_active
                                  ? "Pause schedule"
                                  : "Resume schedule"
                              }
                              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                            >
                              {sched.is_active ? (
                                <Pause className="h-4 w-4" />
                              ) : (
                                <Play className="h-4 w-4" />
                              )}
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleDeleteSchedule(sched)}
                              title="Delete schedule"
                              className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-600"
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
        )
      ) : resultCodes.length === 0 ? (
        <div className="p-8 text-center text-sm text-slate-500">
          No inspection result codes configured yet.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-semibold tracking-wide text-slate-500 uppercase">
                <th className="px-6 py-3">Result Code</th>
                <th className="px-4 py-3">Auto Follow-Up Rule</th>
                <th className="px-4 py-3">Status</th>
                {canManage && (
                  <th className="px-6 py-3 text-right">Actions</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {resultCodes.map((rc) => {
                const isBusy = busyId === rc.id;
                return (
                  <tr key={rc.id} className="hover:bg-slate-50/70">
                    <td className="px-6 py-4">
                      <div className="flex items-start gap-3">
                        <span
                          className="mt-1 h-3.5 w-3.5 shrink-0 rounded-full ring-2 ring-slate-200"
                          style={{ backgroundColor: rc.color }}
                        />
                        <div>
                          <div className="font-medium text-slate-900">
                            {rc.label}
                          </div>
                          <div className="font-mono text-xs text-slate-500">
                            {rc.code}
                          </div>
                          {rc.description && (
                            <div className="mt-0.5 max-w-md text-xs text-slate-500">
                              {rc.description}
                            </div>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-4">
                      {rc.auto_create_inspection ? (
                        <div className="space-y-1">
                          <span className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-800">
                            <CalendarClock className="h-3.5 w-3.5" />
                            Auto-schedules follow-up in{" "}
                            {rc.followup_interval_days} day
                            {rc.followup_interval_days === 1 ? "" : "s"}
                          </span>
                          {rc.followup_notes && (
                            <div className="max-w-sm text-xs text-slate-500">
                              {rc.followup_notes}
                            </div>
                          )}
                        </div>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2.5 py-0.5 text-xs text-slate-600">
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                          No automatic follow-up
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-4">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${
                          rc.is_active
                            ? "bg-emerald-50 text-emerald-700"
                            : "bg-slate-100 text-slate-600"
                        }`}
                      >
                        {rc.is_active ? "Active" : "Archived"}
                      </span>
                    </td>
                    {canManage && (
                      <td className="px-6 py-4">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => openEditResultCode(rc)}
                            title="Edit result code"
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              void handleToggleResultCodeActive(rc)
                            }
                            title={
                              rc.is_active
                                ? "Archive result code"
                                : "Restore result code"
                            }
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                          >
                            {rc.is_active ? (
                              <Archive className="h-4 w-4" />
                            ) : (
                              <ArchiveRestore className="h-4 w-4" />
                            )}
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleDeleteResultCode(rc)}
                            title="Delete result code"
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-600"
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

      {/* Schedule Modal */}
      {schedModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-xl bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <h3 className="text-lg font-semibold text-slate-900">
                {editingSchedule
                  ? `Edit "${editingSchedule.name}"`
                  : "Create Maintenance Schedule"}
              </h3>
              <button
                type="button"
                onClick={() => setSchedModalOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form
              onSubmit={handleSaveSchedule}
              className="space-y-4 overflow-y-auto px-6 py-5"
            >
              {schedError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
                  {schedError}
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Schedule Name *
                </label>
                <input
                  type="text"
                  value={schedName}
                  onChange={(e) => setSchedName(e.target.value)}
                  placeholder="e.g. Quarterly Hydrant Pressure Check"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                  required
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Asset Type *
                  </label>
                  <select
                    value={schedAssetTypeId}
                    onChange={(e) => setSchedAssetTypeId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                    required
                  >
                    {assetTypes.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label} ({t.code})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Task Generated *
                  </label>
                  <select
                    value={schedTaskType}
                    onChange={(e) =>
                      setSchedTaskType(e.target.value as ScheduleTaskType)
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                  >
                    <option value="inspection">Scheduled Inspection</option>
                    <option value="work_order">Maintenance Work Order</option>
                  </select>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Repeat Every (Days) *
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="3650"
                    value={schedIntervalDays}
                    onChange={(e) => setSchedIntervalDays(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                    required
                  />
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {INTERVAL_PRESETS.map((p) => (
                      <button
                        key={p.days}
                        type="button"
                        onClick={() => setSchedIntervalDays(String(p.days))}
                        className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] text-slate-600 hover:bg-slate-100"
                      >
                        {p.days}d
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Next Run Date
                  </label>
                  <input
                    type="date"
                    value={schedNextRunDate}
                    onChange={(e) => setSchedNextRunDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                  />
                </div>
              </div>

              {schedTaskType === "work_order" ? (
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      Default Work Order Title
                    </label>
                    <input
                      type="text"
                      value={schedDefaultTitle}
                      onChange={(e) => setSchedDefaultTitle(e.target.value)}
                      placeholder="Defaults to schedule name"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      Default Priority
                    </label>
                    <select
                      value={schedDefaultPriority}
                      onChange={(e) =>
                        setSchedDefaultPriority(
                          e.target.value as WorkOrderPriority,
                        )
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                    >
                      <option value="low">Low</option>
                      <option value="medium">Medium</option>
                      <option value="high">High</option>
                      <option value="critical">Critical</option>
                    </select>
                  </div>
                </div>
              ) : (
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Default Assigned Inspector / Crew
                  </label>
                  <input
                    type="text"
                    value={schedDefaultInspector}
                    onChange={(e) => setSchedDefaultInspector(e.target.value)}
                    placeholder="Unassigned (default)"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                  />
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Default Scope / Notes
                </label>
                <textarea
                  rows={2}
                  value={schedDefaultNotes}
                  onChange={(e) => setSchedDefaultNotes(e.target.value)}
                  placeholder="Instructions included on every scheduled inspection or work order..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                />
              </div>

              <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={schedIsActive}
                  onChange={(e) => setSchedIsActive(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300"
                />
                Schedule active (evaluates automatically when due)
              </label>

              <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
                <button
                  type="button"
                  onClick={() => setSchedModalOpen(false)}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingSched}
                  className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  {savingSched
                    ? "Saving..."
                    : editingSchedule
                      ? "Save Changes"
                      : "Create Schedule"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Result Code Modal */}
      {rcModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-xl bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <h3 className="text-lg font-semibold text-slate-900">
                {editingCode
                  ? `Edit "${editingCode.label}"`
                  : "Create Inspection Result Code"}
              </h3>
              <button
                type="button"
                onClick={() => setRcModalOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form
              onSubmit={handleSaveResultCode}
              className="space-y-4 overflow-y-auto px-6 py-5"
            >
              {rcError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
                  {rcError}
                </div>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Display Label *
                  </label>
                  <input
                    type="text"
                    value={rcLabel}
                    onChange={(e) => {
                      const val = e.target.value;
                      setRcLabel(val);
                      if (!editingCode && !rcCodeManual) {
                        setRcCode(slugifyCode(val));
                      }
                    }}
                    placeholder="e.g. Needs 14-Day Re-Check"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                    required
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Code *
                  </label>
                  <input
                    type="text"
                    value={rcCode}
                    onChange={(e) => {
                      setRcCodeManual(true);
                      setRcCode(e.target.value.toUpperCase());
                    }}
                    placeholder="e.g. RECHECK_14D"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm uppercase focus:border-slate-900 focus:outline-none"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Badge Color *
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={/^#[0-9A-Fa-f]{6}$/.test(rcColor) ? rcColor : "#f59e0b"}
                    onChange={(e) => setRcColor(e.target.value)}
                    className="h-9 w-11 cursor-pointer rounded border border-slate-300 bg-white p-0.5"
                  />
                  <input
                    type="text"
                    value={rcColor}
                    onChange={(e) => setRcColor(e.target.value)}
                    className="w-28 rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-sm focus:border-slate-900 focus:outline-none"
                  />
                  <div className="flex flex-wrap gap-1">
                    {COLOR_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setRcColor(preset)}
                        className={`h-5 w-5 rounded-full border ${
                          rcColor.toLowerCase() === preset
                            ? "border-slate-900 ring-2 ring-slate-300"
                            : "border-white"
                        }`}
                        style={{ backgroundColor: preset }}
                      />
                    ))}
                  </div>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Description
                </label>
                <textarea
                  rows={2}
                  value={rcDescription}
                  onChange={(e) => setRcDescription(e.target.value)}
                  placeholder="When should inspectors pick this result code?"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                />
              </div>

              <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/80 p-4">
                <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-900">
                  <input
                    type="checkbox"
                    checked={rcAutoCreate}
                    onChange={(e) => setRcAutoCreate(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300"
                  />
                  Automatically insert follow-up inspection on the asset
                </label>

                {rcAutoCreate && (
                  <div className="grid gap-3 pt-1 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700">
                        Due In (Days) *
                      </label>
                      <input
                        type="number"
                        min="1"
                        max="3650"
                        value={rcFollowupDays}
                        onChange={(e) => setRcFollowupDays(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm focus:border-slate-900 focus:outline-none"
                        required
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700">
                        Auto Follow-Up Notes
                      </label>
                      <input
                        type="text"
                        value={rcFollowupNotes}
                        onChange={(e) => setRcFollowupNotes(e.target.value)}
                        placeholder="Optional instructions for follow-up"
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm focus:border-slate-900 focus:outline-none"
                      />
                    </div>
                  </div>
                )}
              </div>

              <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={rcIsActive}
                  onChange={(e) => setRcIsActive(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300"
                />
                Result code active
              </label>

              <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
                <button
                  type="button"
                  onClick={() => setRcModalOpen(false)}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingRc}
                  className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  {savingRc
                    ? "Saving..."
                    : editingCode
                      ? "Save Changes"
                      : "Create Result Code"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
