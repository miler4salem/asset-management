import { useCallback, useEffect, useState } from "react";
import { ChevronDown, ChevronRight, History, RotateCcw, Search } from "lucide-react";
import { fetchAuditLogs } from "../../api/permitting";
import { useAuthDomain } from "../../contexts/AuthDomainContext";
import type { AuditAction, AuditLogEntry } from "../../types/permitting";
import { formatDateTime } from "../../utils/format";

interface AuditLogPanelProps {
  onNotify: (kind: "success" | "error", text: string) => void;
}

const ACTION_BADGE: Record<AuditAction, string> = {
  INSERT: "border-emerald-200 bg-emerald-50 text-emerald-700",
  UPDATE: "border-sky-200 bg-sky-50 text-sky-800",
  DELETE: "border-rose-200 bg-rose-50 text-rose-700",
};

export function AuditLogPanel({ onNotify }: AuditLogPanelProps) {
  const { activeDomainId, activeDomain } = useAuthDomain();
  const [entries, setEntries] = useState<AuditLogEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [schemaFilter, setSchemaFilter] = useState("");
  const [actionFilter, setActionFilter] = useState<AuditAction | "">("");
  const [currentDomainOnly, setCurrentDomainOnly] = useState(false);
  const [search, setSearch] = useState("");
  const [expandedId, setExpandedId] = useState<number | null>(null);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchAuditLogs({
        schema_name: schemaFilter || undefined,
        action: actionFilter || undefined,
        search: search.trim() || undefined,
        current_domain_only: currentDomainOnly || undefined,
        limit: 100,
      });
      setEntries(res.items);
      setTotal(res.total);
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error
          ? err.message
          : "Could not load audit log entries.",
      );
    } finally {
      setLoading(false);
    }
  }, [schemaFilter, actionFilter, search, currentDomainOnly, activeDomainId, onNotify]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center gap-2.5">
          <History className="h-5 w-5 text-slate-700" />
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Unified Audit Trail ({total})
            </h2>
            <p className="text-xs text-slate-500">
              Row-level INSERT, UPDATE, and DELETE snapshots captured by{" "}
              <code>public.log_table_changes()</code>.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void loadLogs()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
        >
          <RotateCcw
            className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
          />
          Refresh
        </button>
      </div>

      <div className="flex flex-wrap gap-2 rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search table, record ID, or actor..."
            className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pr-3 pl-8 text-xs text-slate-900 focus:border-sky-500 focus:bg-white focus:outline-none"
          />
        </div>
        <select
          value={schemaFilter}
          onChange={(e) => setSchemaFilter(e.target.value)}
          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700"
        >
          <option value="">All Schemas</option>
          <option value="permitting">permitting</option>
          <option value="gis">gis</option>
          <option value="public">public</option>
        </select>
        <select
          value={actionFilter}
          onChange={(e) => setActionFilter(e.target.value as AuditAction | "")}
          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700"
        >
          <option value="">All Actions</option>
          <option value="INSERT">INSERT</option>
          <option value="UPDATE">UPDATE</option>
          <option value="DELETE">DELETE</option>
        </select>
        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700">
          <input
            type="checkbox"
            checked={currentDomainOnly}
            onChange={(e) => setCurrentDomainOnly(e.target.checked)}
            className="h-3.5 w-3.5 rounded border-slate-300 text-sky-600"
          />
          <span>
            Current department only
            {activeDomain ? ` (${activeDomain.code})` : ""}
          </span>
        </label>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="divide-y divide-slate-100">
          {entries.map((entry) => {
            const expanded = expandedId === entry.id;
            return (
              <div key={entry.id} className="text-xs">
                <button
                  type="button"
                  onClick={() => setExpandedId(expanded ? null : entry.id)}
                  className="flex w-full flex-wrap items-center justify-between gap-2 px-4 py-3 text-left hover:bg-slate-50"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    {expanded ? (
                      <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
                    )}
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${ACTION_BADGE[entry.action]}`}
                    >
                      {entry.action}
                    </span>
                    <span className="font-mono font-semibold text-slate-900">
                      {entry.schema_name}.{entry.table_name}
                    </span>
                    {entry.record_id && (
                      <span className="font-mono text-[11px] text-slate-500">
                        {entry.record_id}
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {entry.changed_by_name
                      ? `${entry.changed_by_name} (${entry.changed_by_email ?? ""})`
                      : entry.changed_by
                        ? entry.changed_by
                        : "System / SQL"}
                    {" · "}
                    {formatDateTime(entry.changed_at)}
                  </div>
                </button>

                {expanded && (
                  <div className="grid gap-3 border-t border-slate-100 bg-slate-50 p-4 md:grid-cols-2">
                    <div>
                      <div className="mb-1 text-[11px] font-semibold text-slate-600">
                        old_data
                      </div>
                      <pre className="max-h-60 overflow-auto rounded-lg border border-slate-200 bg-white p-2.5 font-mono text-[11px] text-slate-800">
                        {entry.old_data
                          ? JSON.stringify(entry.old_data, null, 2)
                          : "null"}
                      </pre>
                    </div>
                    <div>
                      <div className="mb-1 text-[11px] font-semibold text-slate-600">
                        new_data
                      </div>
                      <pre className="max-h-60 overflow-auto rounded-lg border border-slate-200 bg-white p-2.5 font-mono text-[11px] text-slate-800">
                        {entry.new_data
                          ? JSON.stringify(entry.new_data, null, 2)
                          : "null"}
                      </pre>
                    </div>
                  </div>
                )}
              </div>
            );
          })}

          {!loading && entries.length === 0 && (
            <div className="px-4 py-8 text-center text-xs text-slate-500">
              No audit entries match the current filters.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
