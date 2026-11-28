import { API_BASE_URL } from "../config/map";
import type {
  AssetCreateInput,
  AssetDetail,
  AssetFeatureCollection,
  AssetFilterParams,
  AssetStatus,
  AssetUpdateInput,
  Inspection,
  InspectionCreateInput,
  MetricsSummary,
  WorkOrder,
  WorkOrderCreateInput,
  WorkOrderUpdateInput,
} from "../types/gis";
import { ApiError, apiRequest, clearAuthToken, getAuthToken } from "./client";

function buildAssetQueryString(filters: AssetFilterParams = {}): string {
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
  const qs = params.toString();
  return qs ? `?${qs}` : "";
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

export async function deleteInspection(inspectionId: string): Promise<void> {
  return apiRequest<void>(`/api/inspections/${inspectionId}`, {
    method: "DELETE",
    timeoutMs: 20000,
  });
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
  const token = getAuthToken();
  const params = new URLSearchParams(
    buildAssetQueryString(filters).replace(/^\?/, ""),
  );
  params.set("format", format);

  const response = await fetch(
    `${API_BASE_URL}/api/assets/export?${params.toString()}`,
    {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    },
  );

  if (!response.ok) {
    let message = `Export failed with HTTP ${response.status}`;
    try {
      const body = (await response.json()) as { detail?: string };
      if (typeof body.detail === "string" && body.detail.trim()) {
        message = body.detail;
      }
    } catch {
      // Ignore non-JSON error body
    }
    if (response.status === 401) {
      clearAuthToken();
    }
    throw new ApiError(response.status, message);
  }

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
