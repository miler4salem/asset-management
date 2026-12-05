import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  CheckSquare,
  DollarSign,
  FolderKanban,
  Plus,
  RotateCcw,
  Trash2,
} from "lucide-react";
import {
  createFeeSchedule,
  createPermitSubtype,
  createPermitType,
  createTaskTemplate,
  deleteFeeSchedule,
  deletePermitSubtype,
  deletePermitType,
  deleteTaskTemplate,
  fetchFeeSchedules,
  fetchPermitSubtypes,
  fetchPermitTypes,
  fetchTaskTemplates,
} from "../../api/permitting";
import type { Role } from "../../types/admin";
import type {
  FeeCalculationType,
  FeeSchedule,
  PermitSubtype,
  PermitType,
  WorkflowTaskTemplate,
} from "../../types/permitting";
import { formatCurrency, slugifyCode } from "../../utils/format";

interface PermitConfigPanelProps {
  roles: Role[];
  canManage: boolean;
  onNotify: (kind: "success" | "error", text: string) => void;
}

export function PermitConfigPanel({
  roles,
  canManage,
  onNotify,
}: PermitConfigPanelProps) {
  const [loading, setLoading] = useState(true);
  const [types, setTypes] = useState<PermitType[]>([]);
  const [subtypes, setSubtypes] = useState<PermitSubtype[]>([]);
  const [selectedSubtypeId, setSelectedSubtypeId] = useState<string>("");
  const [taskTemplates, setTaskTemplates] = useState<WorkflowTaskTemplate[]>(
    [],
  );
  const [feeSchedules, setFeeSchedules] = useState<FeeSchedule[]>([]);

  // New Permit Type
  const [typeName, setTypeName] = useState("");
  const [typeCode, setTypeCode] = useState("");
  const [savingType, setSavingType] = useState(false);

  // New Permit Subtype
  const [subTypeId, setSubTypeId] = useState("");
  const [subName, setSubName] = useState("");
  const [subCode, setSubCode] = useState("");
  const [subPrefix, setSubPrefix] = useState("");
  const [subExpDays, setSubExpDays] = useState("180");
  const [reqContractor, setReqContractor] = useState(true);
  const [reqDesignPro, setReqDesignPro] = useState(false);
  const [savingSub, setSavingSub] = useState(false);

  // New Workflow Task Template
  const [taskStepOrder, setTaskStepOrder] = useState("1");
  const [taskName, setTaskName] = useState("");
  const [taskRoleCode, setTaskRoleCode] = useState("SUPERVISOR");
  const [taskBlocking, setTaskBlocking] = useState(true);
  const [taskDueDays, setTaskDueDays] = useState("7");
  const [savingTask, setSavingTask] = useState(false);

  // New Fee Schedule
  const [feeCode, setFeeCode] = useState("");
  const [feeDesc, setFeeDesc] = useState("");
  const [feeCalcType, setFeeCalcType] = useState<FeeCalculationType>("flat");
  const [feeAmount, setFeeAmount] = useState("100");
  const [feeRequired, setFeeRequired] = useState(true);
  const [savingFee, setSavingFee] = useState(false);

  const loadConfig = useCallback(async () => {
    setLoading(true);
    try {
      const [typeRows, subtypeRows] = await Promise.all([
        fetchPermitTypes(false),
        fetchPermitSubtypes({ activeOnly: false }),
      ]);
      setTypes(typeRows);
      setSubtypes(subtypeRows);
      if (!subTypeId && typeRows.length > 0) {
        setSubTypeId(typeRows[0].id);
      }
      if (!selectedSubtypeId && subtypeRows.length > 0) {
        setSelectedSubtypeId(subtypeRows[0].id);
      }
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error
          ? err.message
          : "Could not load permitting configuration.",
      );
    } finally {
      setLoading(false);
    }
  }, [onNotify, selectedSubtypeId, subTypeId]);

  const loadSubtypeChildren = useCallback(async (subtypeId: string) => {
    if (!subtypeId) {
      setTaskTemplates([]);
      setFeeSchedules([]);
      return;
    }
    try {
      const [tasks, fees] = await Promise.all([
        fetchTaskTemplates(subtypeId),
        fetchFeeSchedules(subtypeId),
      ]);
      setTaskTemplates(tasks);
      setFeeSchedules(fees);
      setTaskStepOrder(String(tasks.length + 1));
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error
          ? err.message
          : "Could not load subtype templates.",
      );
    }
  }, [onNotify]);

  useEffect(() => {
    void loadConfig();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    void loadSubtypeChildren(selectedSubtypeId);
  }, [selectedSubtypeId, loadSubtypeChildren]);

  const handleCreateType = async (e: FormEvent) => {
    e.preventDefault();
    setSavingType(true);
    try {
      const created = await createPermitType({
        code: typeCode.trim() || slugifyCode(typeName),
        name: typeName.trim(),
        description: null,
        is_active: true,
      });
      setTypeName("");
      setTypeCode("");
      await loadConfig();
      setSubTypeId(created.id);
      onNotify("success", `Created permit type "${created.name}".`);
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "Could not create permit type.",
      );
    } finally {
      setSavingType(false);
    }
  };

  const handleDeleteType = async (id: string) => {
    try {
      await deletePermitType(id);
      await loadConfig();
      onNotify("success", "Permit type deleted.");
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "Could not delete permit type.",
      );
    }
  };

  const handleCreateSubtype = async (e: FormEvent) => {
    e.preventDefault();
    if (!subTypeId) return;
    setSavingSub(true);
    try {
      const created = await createPermitSubtype({
        permit_type_id: subTypeId,
        code: subCode.trim() || slugifyCode(subName),
        name: subName.trim(),
        prefix: subPrefix.trim().toUpperCase(),
        description: null,
        default_expiration_days: Number(subExpDays) || 180,
        requires_licensed_contractor: reqContractor,
        requires_design_professional: reqDesignPro,
        is_active: true,
      });
      setSubName("");
      setSubCode("");
      setSubPrefix("");
      await loadConfig();
      setSelectedSubtypeId(created.id);
      onNotify("success", `Created permit subtype "${created.name}".`);
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "Could not create subtype.",
      );
    } finally {
      setSavingSub(false);
    }
  };

  const handleDeleteSubtype = async (id: string) => {
    try {
      await deletePermitSubtype(id);
      await loadConfig();
      onNotify("success", "Permit subtype deleted.");
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "Could not delete subtype.",
      );
    }
  };

  const handleCreateTaskTemplate = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedSubtypeId) return;
    setSavingTask(true);
    try {
      await createTaskTemplate(selectedSubtypeId, {
        step_order: Number(taskStepOrder) || 1,
        task_name: taskName.trim(),
        assigned_role_code: taskRoleCode || null,
        is_blocking: taskBlocking,
        default_due_days: taskDueDays ? Number(taskDueDays) : null,
        is_active: true,
      });
      setTaskName("");
      await Promise.all([loadConfig(), loadSubtypeChildren(selectedSubtypeId)]);
      onNotify("success", "Added workflow task template.");
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "Could not add task template.",
      );
    } finally {
      setSavingTask(false);
    }
  };

  const handleCreateFeeSchedule = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedSubtypeId) return;
    setSavingFee(true);
    try {
      await createFeeSchedule(selectedSubtypeId, {
        fee_code: feeCode.trim() || slugifyCode(feeDesc),
        description: feeDesc.trim(),
        calculation_type: feeCalcType,
        base_amount: Number(feeAmount) || 0,
        is_required: feeRequired,
        is_active: true,
      });
      setFeeCode("");
      setFeeDesc("");
      await Promise.all([loadConfig(), loadSubtypeChildren(selectedSubtypeId)]);
      onNotify("success", "Added fee schedule line item.");
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "Could not add fee schedule.",
      );
    } finally {
      setSavingFee(false);
    }
  };

  const selectedSubtype = subtypes.find((s) => s.id === selectedSubtypeId);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Permitting Types, Workflows &amp; Fee Schedules
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Configure permit classifications, compliance gates, and default
            tasks/fees cloned on submission.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadConfig()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
        >
          <RotateCcw
            className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
          />
          Refresh
        </button>
      </div>

      {/* Permit Types & Subtypes */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900">
            <FolderKanban className="h-4 w-4 text-sky-600" />
            Permit Types ({types.length})
          </div>
          <div className="space-y-2">
            {types.map((pt) => (
              <div
                key={pt.id}
                className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-xs"
              >
                <div>
                  <span className="font-semibold text-slate-900">
                    {pt.name}
                  </span>{" "}
                  <span className="font-mono text-[11px] text-slate-500">
                    ({pt.code})
                  </span>
                  <div className="text-[11px] text-slate-500">
                    {pt.subtype_count} subtype(s)
                  </div>
                </div>
                {canManage && (
                  <button
                    type="button"
                    onClick={() => void handleDeleteType(pt.id)}
                    className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>

          {canManage && (
            <form
              onSubmit={(e) => void handleCreateType(e)}
              className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-3"
            >
              <input
                type="text"
                required
                value={typeName}
                onChange={(e) => setTypeName(e.target.value)}
                placeholder="Type Name (e.g. Zoning)"
                className="min-w-[140px] flex-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
              />
              <input
                type="text"
                value={typeCode}
                onChange={(e) => setTypeCode(e.target.value)}
                placeholder="CODE"
                className="w-28 rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs"
              />
              <button
                type="submit"
                disabled={savingType}
                className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Type
              </button>
            </form>
          )}
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-3 text-sm font-semibold text-slate-900">
            Permit Subtypes ({subtypes.length})
          </div>
          <div className="max-h-60 space-y-2 overflow-y-auto">
            {subtypes.map((st) => {
              const selected = st.id === selectedSubtypeId;
              return (
                <div
                  key={st.id}
                  onClick={() => setSelectedSubtypeId(st.id)}
                  className={`flex cursor-pointer items-center justify-between rounded-lg border px-3 py-2 text-xs transition ${
                    selected
                      ? "border-slate-900 bg-slate-900 text-white"
                      : "border-slate-200 bg-white text-slate-900 hover:bg-slate-50"
                  }`}
                >
                  <div>
                    <div className="font-semibold">
                      {st.permit_type_name} · {st.name}{" "}
                      <span className="font-mono text-[11px] opacity-80">
                        [{st.prefix}]
                      </span>
                    </div>
                    <div
                      className={`text-[11px] ${
                        selected ? "text-slate-300" : "text-slate-500"
                      }`}
                    >
                      {st.task_template_count} tasks · {st.fee_schedule_count}{" "}
                      fees · Exp {st.default_expiration_days}d
                      {st.requires_licensed_contractor ? " · Lic Contractor" : ""}
                      {st.requires_design_professional ? " · Design Pro" : ""}
                    </div>
                  </div>
                  {canManage && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleDeleteSubtype(st.id);
                      }}
                      className={`rounded p-1 ${
                        selected
                          ? "text-slate-300 hover:bg-white/15 hover:text-white"
                          : "text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      }`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {canManage && types.length > 0 && (
            <form
              onSubmit={(e) => void handleCreateSubtype(e)}
              className="mt-4 space-y-2 border-t border-slate-100 pt-3"
            >
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <select
                  value={subTypeId}
                  onChange={(e) => setSubTypeId(e.target.value)}
                  className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                >
                  {types.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  required
                  value={subName}
                  onChange={(e) => setSubName(e.target.value)}
                  placeholder="Subtype Name"
                  className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                />
                <input
                  type="text"
                  required
                  maxLength={12}
                  value={subPrefix}
                  onChange={(e) => setSubPrefix(e.target.value)}
                  placeholder="Prefix (ROW)"
                  className="rounded-lg border border-slate-300 px-2 py-1.5 font-mono text-xs uppercase"
                />
                <input
                  type="number"
                  min={1}
                  max={3650}
                  value={subExpDays}
                  onChange={(e) => setSubExpDays(e.target.value)}
                  placeholder="Exp Days"
                  className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-3">
                  <label className="flex items-center gap-1.5 text-slate-700">
                    <input
                      type="checkbox"
                      checked={reqContractor}
                      onChange={(e) => setReqContractor(e.target.checked)}
                    />
                    Req. Licensed Contractor
                  </label>
                  <label className="flex items-center gap-1.5 text-slate-700">
                    <input
                      type="checkbox"
                      checked={reqDesignPro}
                      onChange={(e) => setReqDesignPro(e.target.checked)}
                    />
                    Req. Design Pro
                  </label>
                </div>
                <button
                  type="submit"
                  disabled={savingSub}
                  className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Subtype
                </button>
              </div>
            </form>
          )}
        </section>
      </div>

      {/* Subtype Workflow Task Templates & Fee Schedules */}
      {selectedSubtype && (
        <div className="grid gap-6 lg:grid-cols-2">
          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900">
              <CheckSquare className="h-4 w-4 text-indigo-600" />
              Workflow Templates for {selectedSubtype.name} (
              {taskTemplates.length})
            </div>

            <div className="space-y-2">
              {taskTemplates.map((wt) => (
                <div
                  key={wt.id}
                  className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-xs"
                >
                  <div>
                    <span className="mr-1.5 font-mono font-semibold text-slate-500">
                      #{wt.step_order}
                    </span>
                    <span className="font-semibold text-slate-900">
                      {wt.task_name}
                    </span>
                    <div className="text-[11px] text-slate-500">
                      Role: {wt.assigned_role_code || "Any"} ·{" "}
                      {wt.is_blocking ? "Blocking" : "Non-blocking"}
                      {wt.default_due_days
                        ? ` · Due +${wt.default_due_days}d`
                        : ""}
                    </div>
                  </div>
                  {canManage && (
                    <button
                      type="button"
                      onClick={() =>
                        void deleteTaskTemplate(wt.id).then(() =>
                          Promise.all([
                            loadConfig(),
                            loadSubtypeChildren(selectedSubtype.id),
                          ]),
                        )
                      }
                      className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>

            {canManage && (
              <form
                onSubmit={(e) => void handleCreateTaskTemplate(e)}
                className="mt-4 grid grid-cols-2 gap-2 border-t border-slate-100 pt-3 sm:grid-cols-5"
              >
                <input
                  type="number"
                  min={1}
                  value={taskStepOrder}
                  onChange={(e) => setTaskStepOrder(e.target.value)}
                  className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                  title="Step order"
                />
                <input
                  type="text"
                  required
                  value={taskName}
                  onChange={(e) => setTaskName(e.target.value)}
                  placeholder="Task name"
                  className="col-span-2 rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                />
                <select
                  value={taskRoleCode}
                  onChange={(e) => setTaskRoleCode(e.target.value)}
                  className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                >
                  <option value="">Any Role</option>
                  {roles.map((r) => (
                    <option key={r.id} value={r.code}>
                      {r.code}
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  disabled={savingTask}
                  className="rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-white"
                >
                  Add Step
                </button>
                <label className="col-span-2 flex items-center gap-1.5 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={taskBlocking}
                    onChange={(e) => setTaskBlocking(e.target.checked)}
                  />
                  Blocking task
                </label>
                <input
                  type="number"
                  min={1}
                  value={taskDueDays}
                  onChange={(e) => setTaskDueDays(e.target.value)}
                  placeholder="Due days"
                  className="rounded-lg border border-slate-300 px-2 py-1 text-xs"
                />
              </form>
            )}
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900">
              <DollarSign className="h-4 w-4 text-emerald-600" />
              Fee Schedules for {selectedSubtype.name} ({feeSchedules.length})
            </div>

            <div className="space-y-2">
              {feeSchedules.map((fs) => (
                <div
                  key={fs.id}
                  className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-xs"
                >
                  <div>
                    <span className="font-semibold text-slate-900">
                      {fs.description}
                    </span>{" "}
                    <span className="font-mono text-[11px] text-slate-500">
                      ({fs.fee_code})
                    </span>
                    <div className="text-[11px] text-slate-500">
                      {fs.calculation_type} ·{" "}
                      {fs.calculation_type === "percentage"
                        ? `${fs.base_amount}%`
                        : formatCurrency(fs.base_amount)}{" "}
                      · {fs.is_required ? "Required" : "Optional"}
                    </div>
                  </div>
                  {canManage && (
                    <button
                      type="button"
                      onClick={() =>
                        void deleteFeeSchedule(fs.id).then(() =>
                          Promise.all([
                            loadConfig(),
                            loadSubtypeChildren(selectedSubtype.id),
                          ]),
                        )
                      }
                      className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>

            {canManage && (
              <form
                onSubmit={(e) => void handleCreateFeeSchedule(e)}
                className="mt-4 grid grid-cols-2 gap-2 border-t border-slate-100 pt-3 sm:grid-cols-4"
              >
                <input
                  type="text"
                  value={feeCode}
                  onChange={(e) => setFeeCode(e.target.value)}
                  placeholder="FEE_CODE"
                  className="rounded-lg border border-slate-300 px-2 py-1.5 font-mono text-xs uppercase"
                />
                <input
                  type="text"
                  required
                  value={feeDesc}
                  onChange={(e) => setFeeDesc(e.target.value)}
                  placeholder="Description"
                  className="col-span-2 rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                />
                <select
                  value={feeCalcType}
                  onChange={(e) =>
                    setFeeCalcType(e.target.value as FeeCalculationType)
                  }
                  className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                >
                  <option value="flat">Flat ($)</option>
                  <option value="per_sqft">Per Sq Ft ($)</option>
                  <option value="percentage">% of Valuation</option>
                </select>
                <input
                  type="number"
                  required
                  min={0}
                  step="0.01"
                  value={feeAmount}
                  onChange={(e) => setFeeAmount(e.target.value)}
                  placeholder="Base Amount"
                  className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                />
                <label className="flex items-center gap-1.5 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={feeRequired}
                    onChange={(e) => setFeeRequired(e.target.checked)}
                  />
                  Required fee
                </label>
                <button
                  type="submit"
                  disabled={savingFee}
                  className="col-span-2 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white"
                >
                  Add Fee Schedule
                </button>
              </form>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
