from datetime import date, datetime
from typing import Any
from uuid import UUID

from pydantic import BaseModel, Field


class FieldSchemaItem(BaseModel):
    key: str
    label: str
    type: str = "text"
    required: bool = False


class AssetTypeOut(BaseModel):
    id: UUID
    code: str
    label: str
    description: str | None = None
    geometry_type: str
    color: str
    field_schema: list[FieldSchemaItem] = Field(default_factory=list)
    is_active: bool
    asset_count: int = 0
    created_at: datetime
    updated_at: datetime


class AssetSummaryOut(BaseModel):
    id: UUID
    asset_tag: str
    asset_type_id: UUID
    asset_type_code: str
    asset_type_label: str
    asset_type_color: str
    name: str
    status: str
    condition_score: int | None = None
    install_date: date | None = None
    attributes: dict[str, Any] = Field(default_factory=dict)
    longitude: float
    latitude: float
    inspection_count: int = 0
    open_work_order_count: int = 0
    created_at: datetime
    updated_at: datetime


class AssetListOut(BaseModel):
    items: list[AssetSummaryOut]
    total: int
    limit: int
    offset: int


class InspectionOut(BaseModel):
    id: UUID
    asset_id: UUID
    asset_tag: str | None = None
    asset_name: str | None = None
    inspector_name: str
    condition_score: int
    notes: str | None = None
    inspected_at: datetime
    created_at: datetime


class InspectionListOut(BaseModel):
    items: list[InspectionOut]
    total: int
    limit: int
    offset: int


class WorkOrderOut(BaseModel):
    id: UUID
    asset_id: UUID
    asset_tag: str | None = None
    asset_name: str | None = None
    asset_type_code: str | None = None
    asset_type_label: str | None = None
    inspection_id: UUID | None = None
    title: str
    description: str | None = None
    priority: str
    status: str
    estimated_cost: float | None = None
    due_date: date | None = None
    is_overdue: bool = False
    completed_at: datetime | None = None
    created_at: datetime
    updated_at: datetime


class WorkOrderListOut(BaseModel):
    items: list[WorkOrderOut]
    total: int
    limit: int
    offset: int


class AssetDetailOut(BaseModel):
    id: UUID
    asset_tag: str
    name: str
    status: str
    condition_score: int | None = None
    install_date: date | None = None
    attributes: dict[str, Any] = Field(default_factory=dict)
    longitude: float
    latitude: float
    geometry: dict[str, Any]
    asset_type: AssetTypeOut
    inspections: list[InspectionOut] = Field(default_factory=list)
    work_orders: list[WorkOrderOut] = Field(default_factory=list)
    created_at: datetime
    updated_at: datetime


class AssetTypeMetricOut(BaseModel):
    id: UUID
    code: str
    label: str
    color: str
    count: int


class WorkOrderMetricsOut(BaseModel):
    total: int
    open: int
    in_progress: int
    completed: int
    cancelled: int
    overdue: int
    open_by_priority: dict[str, int]
    total_open_estimated_cost: float


class MetricsSummaryOut(BaseModel):
    total_assets: int
    assets_needing_attention: int
    average_condition_score: float | None = None
    by_status: dict[str, int]
    by_condition: dict[str, int]
    by_asset_type: list[AssetTypeMetricOut]
    work_orders: WorkOrderMetricsOut
