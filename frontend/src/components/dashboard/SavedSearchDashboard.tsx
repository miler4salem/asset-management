import { useState, type FormEvent, type ReactNode } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Bookmark,
  CheckCircle2,
  List,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  UserCheck,
} from "lucide-react";
import type {
  AssignedItem,
  DashboardCard,
  SavedSearch,
} from "../../types/dashboard";

export interface QuickActionItem {
  label: string;
  onClick: () => void;
  variant?: "primary" | "secondary";
}

interface SavedSearchDashboardProps {
  title: string;
  subtitle: string;
  searchPlaceholder: string;
  loading: boolean;
  refreshing?: boolean;
  cards: DashboardCard[];
  assignedToMe: AssignedItem[];
  canDeleteShared?: boolean;
  currentUserId: string;
  headerBanner?: ReactNode;
  secondaryActions?: QuickActionItem[];
  onRefresh: () => void;
  onQuickSearch: (query: string) => void;
  onBrowseAll: () => void;
  onSelectCard: (search: SavedSearch) => void;
  onDeleteCard?: (search: SavedSearch) => Promise<void>;
  onSelectAssignedItem: (item: AssignedItem) => void;
  onViewAllAssigned?: () => void;
}

export function SavedSearchDashboard({
  title,
  subtitle,
  searchPlaceholder,
  loading,
  refreshing = false,
  cards,
  assignedToMe,
  canDeleteShared = false,
  currentUserId,
  headerBanner,
  secondaryActions = [],
  onRefresh,
  onQuickSearch,
  onBrowseAll,
  onSelectCard,
  onDeleteCard,
  onSelectAssignedItem,
  onViewAllAssigned,
}: SavedSearchDashboardProps) {
  const [quickQuery, setQuickQuery] = useState("");

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    onQuickSearch(quickQuery.trim());
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6">
      {/* Persistent Top Action Bar */}
      <div className="ui-card p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-[var(--ui-ink)] sm:text-lg">
              {title}
            </h2>
            <p className="mt-0.5 text-xs text-[var(--ui-ink-muted)]">
              {subtitle}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {secondaryActions.map((action) => (
              <button
                key={action.label}
                type="button"
                onClick={action.onClick}
                className={
                  action.variant === "primary"
                    ? "ui-btn-primary px-3 py-1.5 text-xs"
                    : "ui-btn-secondary px-3 py-1.5 text-xs"
                }
              >
                <Plus className="h-3.5 w-3.5" />
                {action.label}
              </button>
            ))}

            <button
              type="button"
              onClick={onBrowseAll}
              className="ui-btn-secondary px-3 py-1.5 text-xs"
            >
              <List className="h-3.5 w-3.5" />
              Browse All
            </button>

            <button
              type="button"
              onClick={onRefresh}
              disabled={refreshing}
              title="Refresh dashboard counts"
              className="ui-btn-secondary px-2.5 py-1.5 text-xs"
            >
              <RotateCcw
                className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
              />
            </button>
          </div>
        </div>

        <form
          onSubmit={handleSubmit}
          className="mt-4 flex flex-wrap items-center gap-2"
        >
          <div className="relative min-w-[240px] flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--ui-ink-muted)]" />
            <input
              type="text"
              value={quickQuery}
              onChange={(e) => setQuickQuery(e.target.value)}
              placeholder={searchPlaceholder}
              className="ui-input w-full py-2 pr-3 pl-9 text-sm"
            />
          </div>
          <button
            type="submit"
            className="ui-btn-primary px-4 py-2 text-xs font-semibold"
          >
            Search
          </button>
        </form>

        {headerBanner && <div className="mt-3">{headerBanner}</div>}
      </div>

      {/* Saved-Search KPI Cards Grid */}
      <section aria-label="Pinned queues">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="flex items-center gap-2 text-xs font-semibold tracking-wider text-[var(--ui-ink-muted)] uppercase">
            <Bookmark className="h-3.5 w-3.5" />
            Department Queues &amp; Saved Searches
          </h3>
          <span className="text-xs text-[var(--ui-ink-muted)]">
            Click any card to open filtered list
          </span>
        </div>

        {loading ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[0, 1, 2, 3].map((idx) => (
              <div
                key={idx}
                className="ui-card h-28 animate-pulse p-4 opacity-60"
              />
            ))}
          </div>
        ) : cards.length === 0 ? (
          <div className="ui-card p-6 text-center text-xs text-[var(--ui-ink-muted)]">
            No pinned queues in this department yet. Use{" "}
            <button
              type="button"
              onClick={onBrowseAll}
              className="font-semibold text-[var(--ui-accent-text)] underline"
            >
              Browse All
            </button>{" "}
            and click <strong>Save Queue</strong> to pin custom searches.
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {cards.map(({ saved_search, count }) => {
              const canDelete =
                Boolean(onDeleteCard) &&
                (saved_search.is_shared
                  ? canDeleteShared
                  : saved_search.created_by === currentUserId);

              return (
                <div
                  key={saved_search.id}
                  onClick={() => onSelectCard(saved_search)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onSelectCard(saved_search);
                    }
                  }}
                  className="ui-card group relative flex cursor-pointer flex-col justify-between p-4 transition hover:border-[var(--ui-accent)] hover:bg-[var(--ui-surface-hover)]"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="inline-block rounded bg-[var(--ui-surface-sunken)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--ui-ink-muted)] uppercase">
                        {saved_search.entity_type.replace("_", " ")}
                      </span>
                      <h4 className="mt-1.5 text-sm font-semibold text-[var(--ui-ink)] group-hover:text-[var(--ui-accent-text)]">
                        {saved_search.name}
                      </h4>
                    </div>

                    <div className="flex items-center gap-1">
                      <span className="text-2xl font-bold text-[var(--ui-ink)] tabular-nums">
                        {count}
                      </span>
                      {canDelete && onDeleteCard && (
                        <button
                          type="button"
                          title="Remove saved queue"
                          onClick={(e) => {
                            e.stopPropagation();
                            void onDeleteCard(saved_search);
                          }}
                          className="rounded p-1 text-[var(--ui-ink-muted)] opacity-0 transition group-hover:opacity-100 hover:text-[var(--ui-danger)]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="mt-3 flex items-center justify-between gap-2 text-xs text-[var(--ui-ink-muted)]">
                    <span className="line-clamp-1">
                      {saved_search.description ??
                        (saved_search.is_shared
                          ? "Shared department queue"
                          : "Personal saved queue")}
                    </span>
                    <ArrowRight className="h-3.5 w-3.5 shrink-0 opacity-60 transition group-hover:translate-x-0.5 group-hover:opacity-100" />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* "Assigned to Me" Strip */}
      <section aria-label="Assigned to me" className="ui-card overflow-hidden">
        <div className="flex items-center justify-between border-b border-[var(--ui-border)] px-4 py-3">
          <div className="flex items-center gap-2">
            <UserCheck className="h-4 w-4 text-[var(--ui-accent-text)]" />
            <h3 className="text-sm font-semibold text-[var(--ui-ink)]">
              Assigned to Me ({assignedToMe.length})
            </h3>
          </div>
          {onViewAllAssigned && (
            <button
              type="button"
              onClick={onViewAllAssigned}
              className="inline-flex items-center gap-1 text-xs font-medium text-[var(--ui-accent-text)] hover:underline"
            >
              Open queue
              <ArrowRight className="h-3 w-3" />
            </button>
          )}
        </div>

        {loading ? (
          <div className="px-4 py-6 text-xs text-[var(--ui-ink-muted)]">
            Loading assigned items...
          </div>
        ) : assignedToMe.length === 0 ? (
          <div className="flex items-center gap-2 px-4 py-6 text-xs text-[var(--ui-ink-muted)]">
            <CheckCircle2 className="h-4 w-4 text-[var(--ui-success)]" />
            Nothing assigned to you is currently open in this department.
          </div>
        ) : (
          <div className="divide-y divide-[var(--ui-border)]">
            {assignedToMe.map((item) => (
              <button
                key={`${item.entity_type}-${item.id}`}
                type="button"
                onClick={() => onSelectAssignedItem(item)}
                className="flex w-full flex-wrap items-center justify-between gap-2 px-4 py-3 text-left transition hover:bg-[var(--ui-surface-hover)]"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded bg-[var(--ui-surface-sunken)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--ui-ink-muted)] uppercase">
                      {item.entity_type.replace("_", " ")}
                    </span>
                    <span className="truncate text-sm font-medium text-[var(--ui-ink)]">
                      {item.title}
                    </span>
                    {item.is_overdue && (
                      <span className="ui-badge-danger inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold">
                        <AlertTriangle className="h-3 w-3" />
                        Overdue
                      </span>
                    )}
                  </div>
                  {item.subtitle && (
                    <div className="mt-0.5 truncate text-xs text-[var(--ui-ink-muted)]">
                      {item.subtitle}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2 text-xs">
                  {item.priority && (
                    <span className="rounded bg-[var(--ui-surface-sunken)] px-2 py-0.5 text-[11px] font-medium text-[var(--ui-ink-secondary)] capitalize">
                      {item.priority}
                    </span>
                  )}
                  <span className="rounded bg-[var(--ui-accent-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--ui-accent-text)] capitalize">
                    {item.status.replace("_", " ")}
                  </span>
                  {item.due_date && (
                    <span className="text-[11px] text-[var(--ui-ink-muted)] tabular-nums">
                      Due {item.due_date}
                    </span>
                  )}
                  <ArrowRight className="h-3.5 w-3.5 text-[var(--ui-ink-muted)]" />
                </div>
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
