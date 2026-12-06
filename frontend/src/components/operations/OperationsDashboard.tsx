import { useEffect, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import {
  deleteSavedSearch,
  fetchOperationsDashboard,
} from "../../api/dashboard";
import { runDueSchedules } from "../../api/gis";
import { useAuthDomain } from "../../contexts/AuthDomainContext";
import type { AssignedItem, SavedSearch } from "../../types/dashboard";
import { SavedSearchDashboard } from "../dashboard/SavedSearchDashboard";

export function OperationsDashboard() {
  const { authUser, activeDomainId, activeDomain, notify } = useAuthDomain();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const lastAutoRunDomainRef = useRef<string | null>(null);

  const canManageWorkOrders =
    authUser?.permissions.includes("work_orders:manage") ?? false;
  const canCreateInspections =
    authUser?.permissions.includes("inspections:create") ?? false;
  const canRunSchedules =
    authUser !== null &&
    (authUser.permissions.includes("asset_types:manage") ||
      canCreateInspections ||
      canManageWorkOrders);
  const canDeleteShared =
    authUser !== null &&
    (authUser.roles.some((r) => r.code === "ADMIN") ||
      authUser.permissions.includes("asset_types:manage"));

  const {
    data,
    isLoading,
    isFetching,
    refetch,
  } = useQuery({
    queryKey: ["dashboard", "operations", activeDomainId],
    queryFn: fetchOperationsDashboard,
    enabled: Boolean(authUser),
  });

  // Evaluate due recurring schedules once per domain mount (no polling loops)
  useEffect(() => {
    if (!canRunSchedules || !activeDomainId) return;
    if (lastAutoRunDomainRef.current === activeDomainId) return;
    lastAutoRunDomainRef.current = activeDomainId;

    void (async () => {
      try {
        const summary = await runDueSchedules();
        if (summary.inspections_created + summary.work_orders_created > 0) {
          await qc.invalidateQueries({
            queryKey: ["dashboard", "operations", activeDomainId],
          });
          notify(
            "success",
            `Auto-scheduled ${summary.inspections_created} inspection(s) and ${summary.work_orders_created} work order(s) from due schedules.`,
          );
        }
      } catch {
        // Non-blocking
      }
    })();
  }, [canRunSchedules, activeDomainId, qc, notify]);

  if (!authUser) return null;

  const handleSelectCard = (search: SavedSearch) => {
    const tab =
      search.entity_type === "inspections" ? "inspections" : "work-orders";
    navigate(`/operations/list?tab=${tab}&savedSearchId=${search.id}`);
  };

  const handleDeleteCard = async (search: SavedSearch) => {
    if (!window.confirm(`Remove saved queue "${search.name}"?`)) return;
    try {
      await deleteSavedSearch(search.id);
      await qc.invalidateQueries({
        queryKey: ["dashboard", "operations", activeDomainId],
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
    const tab =
      item.entity_type === "inspections" ? "inspections" : "work-orders";
    const params = new URLSearchParams({
      tab,
      assigned_to: "me",
    });
    if (item.asset_id) params.set("assetId", item.asset_id);
    navigate(`/operations/list?${params.toString()}`);
  };

  const counts = data?.counts ?? {};
  const secondaryActions = [
    ...(canManageWorkOrders
      ? [
          {
            label: "New Work Order",
            variant: "primary" as const,
            onClick: () =>
              navigate("/operations/list?tab=work-orders&action=new"),
          },
        ]
      : []),
    ...(canCreateInspections
      ? [
          {
            label: "Log Inspection",
            variant: "secondary" as const,
            onClick: () =>
              navigate("/operations/list?tab=inspections&action=new"),
          },
        ]
      : []),
  ];

  return (
    <SavedSearchDashboard
      title={`${activeDomain?.name ?? "Department"} Operations`}
      subtitle={`${counts.total_assets ?? 0} tracked GIS assets · ${counts.open_work_orders ?? 0} open work orders · ${counts.scheduled_inspections ?? 0} scheduled inspections`}
      searchPlaceholder="Quick search work orders by title, address, or asset tag..."
      loading={isLoading}
      refreshing={isFetching && !isLoading}
      cards={data?.cards ?? []}
      assignedToMe={data?.assigned_to_me ?? []}
      canDeleteShared={canDeleteShared}
      currentUserId={authUser.id}
      secondaryActions={secondaryActions}
      onRefresh={() => void refetch()}
      onQuickSearch={(q) =>
        navigate(
          q
            ? `/operations/list?tab=work-orders&search=${encodeURIComponent(q)}`
            : "/operations/list?tab=work-orders",
        )
      }
      onBrowseAll={() => navigate("/operations/list?tab=work-orders")}
      onSelectCard={handleSelectCard}
      onDeleteCard={handleDeleteCard}
      onSelectAssignedItem={handleSelectAssignedItem}
      onViewAllAssigned={() =>
        navigate("/operations/list?tab=work-orders&assigned_to=me")
      }
    />
  );
}
