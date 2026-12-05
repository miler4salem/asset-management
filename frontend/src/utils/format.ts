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
    className: "ui-badge-success",
  },
  needs_repair: {
    label: "Needs Repair",
    className: "ui-badge-danger",
  },
  out_of_service: {
    label: "Out of Service",
    className: "ui-badge-danger",
  },
  retired: {
    label: "Retired",
    className: "ui-badge-neutral",
  },
};

export const WO_PRIORITY_BADGE: Record<WorkOrderPriority, string> = {
  low: "ui-badge-neutral",
  medium: "ui-badge-accent",
  high: "ui-badge-danger",
  critical: "ui-badge-danger",
};

export const WO_STATUS_BADGE: Record<
  WorkOrderStatus,
  { label: string; className: string }
> = {
  open: {
    label: "Open",
    className: "ui-badge-accent",
  },
  in_progress: {
    label: "In Progress",
    className: "ui-badge-accent",
  },
  completed: {
    label: "Completed",
    className: "ui-badge-success",
  },
  cancelled: {
    label: "Cancelled",
    className: "ui-badge-neutral",
  },
};

export const INSPECTION_STATUS_BADGE: Record<
  InspectionStatus,
  { label: string; className: string }
> = {
  scheduled: {
    label: "Scheduled",
    className: "ui-badge-accent",
  },
  completed: {
    label: "Completed",
    className: "ui-badge-success",
  },
  cancelled: {
    label: "Cancelled",
    className: "ui-badge-neutral",
  },
};

export function conditionBadgeClass(score: number | null): string {
  if (score === null) return "ui-badge-neutral";
  if (score >= 4) return "ui-badge-success";
  if (score === 3) return "ui-badge-accent";
  return "ui-badge-danger";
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
    className: "ui-badge-neutral",
  },
  submitted: {
    label: "Submitted",
    className: "ui-badge-accent",
  },
  in_review: {
    label: "In Review",
    className: "ui-badge-accent",
  },
  approved: {
    label: "Approved",
    className: "ui-badge-success",
  },
  issued: {
    label: "Issued",
    className: "ui-badge-success",
  },
  expired: {
    label: "Expired",
    className: "ui-badge-danger",
  },
  closed: {
    label: "Closed",
    className: "ui-badge-neutral",
  },
  cancelled: {
    label: "Cancelled",
    className: "ui-badge-neutral",
  },
};

export const PERMIT_TASK_STATUS_BADGE: Record<
  PermitTaskStatus,
  { label: string; className: string }
> = {
  pending: {
    label: "Pending",
    className: "ui-badge-neutral",
  },
  in_progress: {
    label: "In Progress",
    className: "ui-badge-accent",
  },
  approved: {
    label: "Approved",
    className: "ui-badge-success",
  },
  revisions_required: {
    label: "Revisions Req.",
    className: "ui-badge-danger",
  },
  waived: {
    label: "Waived",
    className: "ui-badge-neutral",
  },
};
