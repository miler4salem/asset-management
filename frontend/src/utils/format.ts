import type {
  AssetStatus,
  InspectionStatus,
  WorkOrderPriority,
  WorkOrderStatus,
} from "../types/gis";
import type { PermitStatus, PermitTaskStatus } from "../types/permitting";

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function slugifyCode(text: string): string {
  return text
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

export function slugifyKey(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

export const ASSET_STATUS_BADGE: Record<
  AssetStatus,
  { label: string; className: string }
> = {
  active: {
    label: "Active",
    className: "border-emerald-200 bg-emerald-50 text-emerald-700",
  },
  needs_repair: {
    label: "Needs Repair",
    className: "border-amber-200 bg-amber-50 text-amber-800",
  },
  out_of_service: {
    label: "Out of Service",
    className: "border-rose-200 bg-rose-50 text-rose-700",
  },
  retired: {
    label: "Retired",
    className: "border-slate-200 bg-slate-100 text-slate-600",
  },
};

export const WO_PRIORITY_BADGE: Record<WorkOrderPriority, string> = {
  low: "bg-slate-100 text-slate-700",
  medium: "bg-sky-50 text-sky-700",
  high: "bg-amber-50 text-amber-800",
  critical: "bg-rose-50 text-rose-700",
};

export const WO_STATUS_BADGE: Record<
  WorkOrderStatus,
  { label: string; className: string }
> = {
  open: {
    label: "Open",
    className: "border-amber-200 bg-amber-50 text-amber-800",
  },
  in_progress: {
    label: "In Progress",
    className: "border-sky-200 bg-sky-50 text-sky-800",
  },
  completed: {
    label: "Completed",
    className: "border-emerald-200 bg-emerald-50 text-emerald-700",
  },
  cancelled: {
    label: "Cancelled",
    className: "border-slate-200 bg-slate-100 text-slate-600",
  },
};

export const INSPECTION_STATUS_BADGE: Record<
  InspectionStatus,
  { label: string; className: string }
> = {
  scheduled: {
    label: "Scheduled",
    className: "border-sky-200 bg-sky-50 text-sky-800",
  },
  completed: {
    label: "Completed",
    className: "border-emerald-200 bg-emerald-50 text-emerald-700",
  },
  cancelled: {
    label: "Cancelled",
    className: "border-slate-200 bg-slate-100 text-slate-600",
  },
};

export function conditionBadgeClass(score: number | null): string {
  if (score === null) return "border-slate-200 bg-slate-100 text-slate-600";
  if (score >= 4) return "border-emerald-200 bg-emerald-50 text-emerald-700";
  if (score === 3) return "border-amber-200 bg-amber-50 text-amber-800";
  return "border-rose-200 bg-rose-50 text-rose-700";
}

export function formatDateTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

export const PERMIT_STATUS_BADGE: Record<
  PermitStatus,
  { label: string; className: string }
> = {
  draft: {
    label: "Draft",
    className: "border-slate-200 bg-slate-100 text-slate-700",
  },
  submitted: {
    label: "Submitted",
    className: "border-sky-200 bg-sky-50 text-sky-800",
  },
  in_review: {
    label: "In Review",
    className: "border-amber-200 bg-amber-50 text-amber-800",
  },
  approved: {
    label: "Approved",
    className: "border-indigo-200 bg-indigo-50 text-indigo-800",
  },
  issued: {
    label: "Issued",
    className: "border-emerald-200 bg-emerald-50 text-emerald-700",
  },
  expired: {
    label: "Expired",
    className: "border-rose-200 bg-rose-50 text-rose-700",
  },
  closed: {
    label: "Closed",
    className: "border-slate-300 bg-slate-200 text-slate-700",
  },
  cancelled: {
    label: "Cancelled",
    className: "border-slate-200 bg-slate-100 text-slate-500",
  },
};

export const PERMIT_TASK_STATUS_BADGE: Record<
  PermitTaskStatus,
  { label: string; className: string }
> = {
  pending: {
    label: "Pending",
    className: "border-slate-200 bg-slate-100 text-slate-700",
  },
  in_progress: {
    label: "In Progress",
    className: "border-sky-200 bg-sky-50 text-sky-800",
  },
  approved: {
    label: "Approved",
    className: "border-emerald-200 bg-emerald-50 text-emerald-700",
  },
  revisions_required: {
    label: "Revisions Req.",
    className: "border-rose-200 bg-rose-50 text-rose-700",
  },
  waived: {
    label: "Waived",
    className: "border-purple-200 bg-purple-50 text-purple-700",
  },
};
