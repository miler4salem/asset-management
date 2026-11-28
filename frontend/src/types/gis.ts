import type { AssetType } from "./admin";

export type AssetStatus =
  | "active"
  | "needs_repair"
  | "out_of_service"
  | "retired";

export type WorkOrderStatus =
  | "open"
  | "in_progress"
  | "completed"
  | "cancelled";

export type WorkOrderPriority = "low" | "medium" | "high" | "critical";

export interface AssetGeoJsonProperties {
  id: string;
  asset_tag: string;
  name: string;
  asset_type_id: string;
  asset_type_code: string;
  asset_type_label: string;
  asset_type_color: string;
  status: AssetStatus;
  condition_score: number | null;
  install_date: string | null;
  attributes: Record<string, unknown>;
  inspection_count: number;
  open_work_order_count: number;
  updated_at: string;
  distance_m?: number;
}

export interface PointGeometry {
  type: "Point";
  coordinates: [number, number];
}

export interface AssetGeoJsonFeature {
  type: "Feature";
  id: string;
  geometry: PointGeometry;
  properties: AssetGeoJsonProperties;
}

export interface AssetFeatureCollection {
  type: "FeatureCollection";
  features: AssetGeoJsonFeature[];
}

export interface Inspection {
  id: string;
  asset_id: string;
  asset_tag: string | null;
  asset_name: string | null;
  inspector_name: string;
  condition_score: number;
  notes: string | null;
  inspected_at: string;
  created_at: string;
}

export interface InspectionCreateInput {
  condition_score: number;
  inspector_name?: string | null;
  notes?: string | null;
  inspected_at?: string | null;
}

export interface WorkOrder {
  id: string;
  asset_id: string;
  asset_tag: string | null;
  asset_name: string | null;
  asset_type_code: string | null;
  asset_type_label: string | null;
  inspection_id: string | null;
  title: string;
  description: string | null;
  priority: WorkOrderPriority;
  status: WorkOrderStatus;
  estimated_cost: number | null;
  due_date: string | null;
  is_overdue: boolean;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface WorkOrderCreateInput {
  asset_id: string;
  inspection_id?: string | null;
  title: string;
  description?: string | null;
  priority: WorkOrderPriority;
  status?: WorkOrderStatus;
  estimated_cost?: number | null;
  due_date?: string | null;
}

export interface WorkOrderUpdateInput {
  inspection_id?: string | null;
  title?: string;
  description?: string | null;
  priority?: WorkOrderPriority;
  status?: WorkOrderStatus;
  estimated_cost?: number | null;
  due_date?: string | null;
  completed_at?: string | null;
}

export interface AssetDetail {
  id: string;
  asset_tag: string;
  name: string;
  status: AssetStatus;
  condition_score: number | null;
  install_date: string | null;
  attributes: Record<string, unknown>;
  longitude: number;
  latitude: number;
  geometry: PointGeometry;
  asset_type: AssetType;
  inspections: Inspection[];
  work_orders: WorkOrder[];
  created_at: string;
  updated_at: string;
}

export interface AssetCreateInput {
  asset_tag?: string | null;
  asset_type_id: string;
  name: string;
  status: AssetStatus;
  condition_score?: number | null;
  install_date?: string | null;
  attributes: Record<string, unknown>;
  longitude: number;
  latitude: number;
}

export interface AssetUpdateInput {
  asset_tag?: string | null;
  asset_type_id?: string;
  name?: string;
  status?: AssetStatus;
  condition_score?: number | null;
  install_date?: string | null;
  attributes?: Record<string, unknown>;
  longitude?: number;
  latitude?: number;
}

export interface AssetTypeMetric {
  id: string;
  code: string;
  label: string;
  color: string;
  count: number;
}

export interface WorkOrderMetrics {
  total: number;
  open: number;
  in_progress: number;
  completed: number;
  cancelled: number;
  overdue: number;
  open_by_priority: Record<WorkOrderPriority, number>;
  total_open_estimated_cost: number;
}

export interface MetricsSummary {
  total_assets: number;
  assets_needing_attention: number;
  average_condition_score: number | null;
  by_status: Record<AssetStatus, number>;
  by_condition: Record<string, number>;
  by_asset_type: AssetTypeMetric[];
  work_orders: WorkOrderMetrics;
}

export interface AssetFilterParams {
  bbox?: string;
  type?: string;
  asset_type_id?: string;
  status?: AssetStatus;
  min_condition?: number;
  max_condition?: number;
  search?: string;
}
