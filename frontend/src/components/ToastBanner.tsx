import { AlertCircle, CheckCircle2, X } from "lucide-react";

export interface ToastMessage {
  id: number;
  kind: "success" | "error";
  text: string;
}

interface ToastBannerProps {
  toast: ToastMessage | null;
  onDismiss: () => void;
}

export function ToastBanner({ toast, onDismiss }: ToastBannerProps) {
  if (!toast) return null;

  return (
    <div className="fixed right-5 bottom-5 z-50 flex max-w-sm items-center gap-2.5 rounded-lg border border-[var(--ui-border-strong)] bg-[var(--ui-surface)] px-4 py-3 text-sm text-[var(--ui-ink)] shadow-xl">
      {toast.kind === "success" ? (
        <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--ui-success)]" />
      ) : (
        <AlertCircle className="h-4 w-4 shrink-0 text-[var(--ui-danger)]" />
      )}
      <span>{toast.text}</span>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss notification"
        className="ml-1 rounded p-0.5 text-[var(--ui-ink-muted)] hover:text-[var(--ui-ink)]"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
