import type {
  AssetCreateInput,
  AssetDetail,
  AssetFeatureCollection,
  AssetFilterParams,
  AssetListParams,
  AssetLookupItem,
  AssetStatus,
  AssetSummary,
  AssetUpdateInput,
  Inspection,
  InspectionCreateInput,
  InspectionListParams,
  InspectionResultCode,
  InspectionResultCodeInput,
  InspectionUpdateInput,
  MaintenanceSchedule,
  MaintenanceScheduleInput,
  MetricsSummary,
  PaginatedList,
  ScheduleRunSummary,
  WorkOrder,
  WorkOrderCreateInput,
  WorkOrderListParams,
  WorkOrderUpdateInput,
} from "../types/gis";
import { apiFetchResponse, apiRequest } from "./client";

function buildAssetSearchParams(
  filters: AssetListParams = {},
): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.bbox) params.set("bbox", filters.bbox);
  if (filters.type) params.set("type", filters.type);
  if (filters.asset_type_id) params.set("asset_type_id", filters.asset_type_id);
  if (filters.status) params.set("status", filters.status);
  if (filters.min_condition !== undefined) {
    params.set("min_condition", String(filters.min_condition));
  }
  if (filters.max_condition !== undefined) {
    params.set("max_condition", String(filters.max_condition));
  }
  if (filters.search?.trim()) params.set("search", filters.search.trim());
  if (filters.limit !== undefined) params.set("limit", String(filters.limit));
  if (filters.offset !== undefined) {
    params.set("offset", String(filters.offset));
  }
  return params;
}

function buildAssetQueryString(filters: AssetListParams = {}): string {
  const qs = buildAssetSearchParams(filters).toString();
  return qs ? `?${qs}` : "";
}

export async function fetchAssetsLookup(
  search?: string,
  limit = 250,
): Promise<AssetLookupItem[]> {
  const params = new URLSearchParams({ limit: String(limit) });
  if (search?.trim()) params.set("search", search.trim());
  return apiRequest<AssetLookupItem[]>(
    `/api/assets/lookup?${params.toString()}`,
    { timeoutMs: 20000 },
  );
}

export async function fetchAssetsList(
  params: AssetListParams = {},
): Promise<PaginatedList<AssetSummary>> {
  return apiRequest<PaginatedList<AssetSummary>>(
    `/api/assets${buildAssetQueryString(params)}`,
    { timeoutMs: 25000 },
  );
}

export async function fetchAssetsGeoJson(
  filters: AssetFilterParams = {},
): Promise<AssetFeatureCollection> {
  return apiRequest<AssetFeatureCollection>(
    `/api/assets/geojson${buildAssetQueryString(filters)}`,
    { timeoutMs: 30000 },
  );
}

export async function fetchNearbyAssets(
  lon: number,
  lat: number,
  radiusM: number,
  filters: { type?: string; status?: AssetStatus } = {},
): Promise<AssetFeatureCollection> {
  const params = new URLSearchParams({
    lon: String(lon),
    lat: String(lat),
    radius_m: String(radiusM),
  });
  if (filters.type) params.set("type", filters.type);
  if (filters.status) params.set("status", filters.status);
  return apiRequest<AssetFeatureCollection>(
    `/api/assets/nearby?${params.toString()}`,
    { timeoutMs: 25000 },
  );
}

export async function fetchAssetDetail(assetId: string): Promise<AssetDetail> {
  return apiRequest<AssetDetail>(`/api/assets/${assetId}`, {
    timeoutMs: 20000,
  });
}

export async function createAsset(
  input: AssetCreateInput,
): Promise<AssetDetail> {
  return apiRequest<AssetDetail>("/api/assets", {
    method: "POST",
    body: JSON.stringify(input),
    timeoutMs: 20000,
  });
}

export async function updateAsset(
  assetId: string,
  input: AssetUpdateInput,
): Promise<AssetDetail> {
  return apiRequest<AssetDetail>(`/api/assets/${assetId}`, {
    method: "PATCH",
    body: JSON.stringify(input),
    timeoutMs: 20000,
  });
}

export async function deleteAsset(assetId: string): Promise<void> {
  return apiRequest<void>(`/api/assets/${assetId}`, {
    method: "DELETE",
    timeoutMs: 20000,
  });
}

export async function fetchInspections(
  filters: InspectionListParams = {},
): Promise<PaginatedList<Inspection>> {
  const params = new URLSearchParams();
  if (filters.saved_search_id) {
    params.set("saved_search_id", filters.saved_search_id);
  }
  if (filters.asset_id) params.set("asset_id", filters.asset_id);
  if (filters.status) params.set("status", filters.status);
  if (filters.statuses) params.set("statuses", filters.statuses);
  if (filters.result_code_id) {
    params.set("result_code_id", filters.result_code_id);
  }
  if (filters.overdue !== undefined) {
    params.set("overdue", String(filters.overdue));
  }
  if (filters.assigned_to) params.set("assigned_to", filters.assigned_to);
  if (filters.min_score !== undefined) {
    params.set("min_score", String(filters.min_score));
  }
  if (filters.max_score !== undefined) {
    params.set("max_score", String(filters.max_score));
  }
  if (filters.inspector?.trim()) {
    params.set("inspector", filters.inspector.trim());
  }
  if (filters.search?.trim()) params.set("search", filters.search.trim());
  if (filters.limit !== undefined) params.set("limit", String(filters.limit));
  if (filters.offset !== undefined) {
    params.set("offset", String(filters.offset));
  }
  const qs = params.toString();
  return apiRequest<PaginatedList<Inspection>>(
    `/api/inspections${qs ? `?${qs}` : ""}`,
    { timeoutMs: 25000 },
  );
}

export async function fetchAssetInspections(
  assetId: string,
): Promise<Inspection[]> {
  return apiRequest<Inspection[]>(`/api/assets/${assetId}/inspections`, {
    timeoutMs: 20000,
  });
}

export async function createAssetInspection(
  assetId: string,
  input: InspectionCreateInput,
): Promise<Inspection> {
  return apiRequest<Inspection>(`/api/assets/${assetId}/inspections`, {
    method: "POST",
    body: JSON.stringify(input),
    timeoutMs: 20000,
  });
}

export async function updateInspection(
  inspectionId: string,
  input: InspectionUpdateInput,
): Promise<Inspection> {
  return apiRequest<Inspection>(`/api/inspections/${inspectionId}`, {
    method: "PATCH",
    body: JSON.stringify(input),
    timeoutMs: 20000,
  });
}

export async function deleteInspection(inspectionId: string): Promise<void> {
  return apiRequest<void>(`/api/inspections/${inspectionId}`, {
    method: "DELETE",
    timeoutMs: 20000,
  });
}

// ---------------------------------------------------------------------------
// Inspection Result Codes & Recurring Maintenance Schedules
// ---------------------------------------------------------------------------

export async function fetchResultCodes(
  includeInactive = false,
): Promise<InspectionResultCode[]> {
  return apiRequest<InspectionResultCode[]>(
    `/api/inspection-result-codes?include_inactive=${includeInactive}`,
    { timeoutMs: 20000 },
  );
}

export async function createResultCode(
  input: InspectionResultCodeInput,
): Promise<InspectionResultCode> {
  return apiRequest<InspectionResultCode>("/api/inspection-result-codes", {
    method: "POST",
    body: JSON.stringify(input),
    timeoutMs: 20000,
  });
}

export async function updateResultCode(
  id: string,
  input: Partial<InspectionResultCodeInput>,
): Promise<InspectionResultCode> {
  return apiRequest<InspectionResultCode>(
    `/api/inspection-result-codes/${id}`,
    {
      method: "PATCH",
      body: JSON.stringify(input),
      timeoutMs: 20000,
    },
  );
}

export async function deleteResultCode(id: string): Promise<void> {
  return apiRequest<void>(`/api/inspection-result-codes/${id}`, {
    method: "DELETE",
    timeoutMs: 20000,
  });
}

export async function fetchSchedules(
  includeInactive = false,
): Promise<MaintenanceSchedule[]> {
  return apiRequest<MaintenanceSchedule[]>(
    `/api/schedules?include_inactive=${includeInactive}`,
    { timeoutMs: 20000 },
  );
}

export async function createSchedule(
  input: MaintenanceScheduleInput,
): Promise<MaintenanceSchedule> {
  return apiRequest<MaintenanceSchedule>("/api/schedules", {
    method: "POST",
    body: JSON.stringify(input),
    timeoutMs: 20000,
  });
}

export async function updateSchedule(
  id: string,
  input: Partial<MaintenanceScheduleInput>,
): Promise<MaintenanceSchedule> {
  return apiRequest<MaintenanceSchedule>(`/api/schedules/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input),
    timeoutMs: 20000,
  });
}

export async function deleteSchedule(id: string): Promise<void> {
  return apiRequest<void>(`/api/schedules/${id}`, {
    method: "DELETE",
    timeoutMs: 20000,
  });
}

export async function runDueSchedules(): Promise<ScheduleRunSummary> {
  return apiRequest<ScheduleRunSummary>("/api/schedules/run-due", {
    method: "POST",
    timeoutMs: 30000,
  });
}

export async function runScheduleNow(id: string): Promise<ScheduleRunSummary> {
  return apiRequest<ScheduleRunSummary>(`/api/schedules/${id}/run`, {
    method: "POST",
    timeoutMs: 30000,
  });
}

export async function fetchWorkOrders(
  filters: WorkOrderListParams = {},
): Promise<PaginatedList<WorkOrder>> {
  const params = new URLSearchParams();
  if (filters.saved_search_id) {
    params.set("saved_search_id", filters.saved_search_id);
  }
  if (filters.status) params.set("status", filters.status);
  if (filters.statuses) params.set("statuses", filters.statuses);
  if (filters.priority) params.set("priority", filters.priority);
  if (filters.priorities) params.set("priorities", filters.priorities);
  if (filters.asset_id) params.set("asset_id", filters.asset_id);
  if (filters.has_asset !== undefined) {
    params.set("has_asset", String(filters.has_asset));
  }
  if (filters.assigned_to) params.set("assigned_to", filters.assigned_to);
  if (filters.overdue !== undefined) {
    params.set("overdue", String(filters.overdue));
  }
  if (filters.search?.trim()) params.set("search", filters.search.trim());
  if (filters.limit !== undefined) params.set("limit", String(filters.limit));
  if (filters.offset !== undefined) {
    params.set("offset", String(filters.offset));
  }
  const qs = params.toString();
  return apiRequest<PaginatedList<WorkOrder>>(
    `/api/work-orders${qs ? `?${qs}` : ""}`,
    { timeoutMs: 25000 },
  );
}

export async function createWorkOrder(
  input: WorkOrderCreateInput,
): Promise<WorkOrder> {
  return apiRequest<WorkOrder>("/api/work-orders", {
    method: "POST",
    body: JSON.stringify(input),
    timeoutMs: 20000,
  });
}

export async function updateWorkOrder(
  workOrderId: string,
  input: WorkOrderUpdateInput,
): Promise<WorkOrder> {
  return apiRequest<WorkOrder>(`/api/work-orders/${workOrderId}`, {
    method: "PATCH",
    body: JSON.stringify(input),
    timeoutMs: 20000,
  });
}

export async function deleteWorkOrder(workOrderId: string): Promise<void> {
  return apiRequest<void>(`/api/work-orders/${workOrderId}`, {
    method: "DELETE",
    timeoutMs: 20000,
  });
}

export async function fetchMetricsSummary(): Promise<MetricsSummary> {
  return apiRequest<MetricsSummary>("/api/metrics/summary", {
    timeoutMs: 25000,
  });
}

export async function downloadAssetsExport(
  format: "geojson" | "csv",
  filters: AssetFilterParams = {},
): Promise<void> {
  const params = new URLSearchParams(
    buildAssetQueryString(filters).replace(/^\?/, ""),
  );
  params.set("format", format);

  const response = await apiFetchResponse(
    `/api/assets/export?${params.toString()}`,
    { timeoutMs: 30000 },
  );

  const blob = await response.blob();
  const objectUrl = window.URL.createObjectURL(blob);
  try {
    const anchor = document.createElement("a");
    anchor.href = objectUrl;
    anchor.download =
      format === "csv" ? "roanoke_assets.csv" : "roanoke_assets.geojson";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } finally {
    window.URL.revokeObjectURL(objectUrl);
  }
}
