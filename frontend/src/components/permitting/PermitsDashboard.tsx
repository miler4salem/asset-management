import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Building2 } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { deleteSavedSearch, fetchPermitsDashboard } from "../../api/dashboard";
import { useAuthDomain } from "../../contexts/AuthDomainContext";
import type { AssignedItem, SavedSearch } from "../../types/dashboard";
import { SavedSearchDashboard } from "../dashboard/SavedSearchDashboard";

export function PermitsDashboard() {
  const { authUser, activeDomainId, activeDomain, switchDomain, notify } =
    useAuthDomain();
  const navigate = useNavigate();
  const qc = useQueryClient();

  const canManagePermits =
    authUser?.permissions.includes("permits:manage") ?? false;
  const canDeleteShared =
    authUser !== null &&
    (authUser.roles.some((r) => r.code === "ADMIN") ||
      authUser.permissions.includes("permits:config"));

  const { data, isLoading, isFetching, refetch } = useQuery({
    queryKey: ["dashboard", "permits", activeDomainId],
    queryFn: fetchPermitsDashboard,
    enabled: Boolean(authUser),
  });

  if (!authUser) return null;

  const permittingDomain = authUser.domains.find(
    (d) => d.code === "PERMITTING",
  );
  const showSwitchBanner =
    activeDomain?.code !== "PERMITTING" &&
    permittingDomain !== undefined &&
    (data?.counts?.total_permits ?? 0) === 0 &&
    !isLoading;

  const handleSelectCard = (search: SavedSearch) => {
    navigate(`/permits/list?savedSearchId=${search.id}`);
  };

  const handleDeleteCard = async (search: SavedSearch) => {
    if (!window.confirm(`Remove saved queue "${search.name}"?`)) return;
    try {
      await deleteSavedSearch(search.id);
      await qc.invalidateQueries({
        queryKey: ["dashboard", "permits", activeDomainId],
      });
      notify("success", `Removed queue "${search.name}".`);
    } catch (err) {
      notify(
        "error",
        err instanceof Error ? err.message : "Could not delete saved queue.",
      );
    }
  };

  const handleSelectAssignedItem = (item: AssignedItem) => {
    if (item.permit_id) {
      navigate(`/permits/list?permitId=${item.permit_id}`);
    } else {
      navigate("/permits/list");
    }
  };

  const counts = data?.counts ?? {};
  const secondaryActions = [
    ...(canManagePermits
      ? [
          {
            label: "New Permit",
            variant: "primary" as const,
            onClick: () => navigate("/permits/list?action=new"),
          },
        ]
      : []),
    {
      label: "Parties & Licenses",
      variant: "secondary" as const,
      onClick: () => navigate("/permits/list?tab=parties"),
    },
  ];

  return (
    <SavedSearchDashboard
      title={`${activeDomain?.name ?? "Municipal"} Permitting`}
      subtitle={`${counts.total_permits ?? 0} total permits · ${counts.active_permits ?? 0} active in review / approved`}
      searchPlaceholder="Quick search permits by permit #, title, or street address..."
      loading={isLoading}
      refreshing={isFetching && !isLoading}
      cards={data?.cards ?? []}
      assignedToMe={data?.assigned_to_me ?? []}
      canDeleteShared={canDeleteShared}
      currentUserId={authUser.id}
      secondaryActions={secondaryActions}
      headerBanner={
        showSwitchBanner && permittingDomain ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--ui-border)] bg-[var(--ui-surface-sunken)] px-3 py-2 text-xs text-[var(--ui-ink-secondary)]">
            <span className="flex items-center gap-2">
              <Building2 className="h-4 w-4 text-[var(--ui-accent-text)]" />
              Currently viewing <strong>{activeDomain?.name}</strong>. Municipal
              permits live in <strong>{permittingDomain.name}</strong>.
            </span>
            <button
              type="button"
              onClick={() => switchDomain(permittingDomain.id)}
              className="inline-flex items-center gap-1 font-semibold text-[var(--ui-accent-text)] hover:underline"
            >
              Switch to {permittingDomain.name}
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : undefined
      }
      onRefresh={() => void refetch()}
      onQuickSearch={(q) =>
        navigate(
          q
            ? `/permits/list?search=${encodeURIComponent(q)}`
            : "/permits/list",
        )
      }
      onBrowseAll={() => navigate("/permits/list")}
      onSelectCard={handleSelectCard}
      onDeleteCard={handleDeleteCard}
      onSelectAssignedItem={handleSelectAssignedItem}
      onViewAllAssigned={() => navigate("/permits/list?status=in_review")}
    />
  );
}
