import re
from datetime import date, datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, Field, field_validator, model_validator

from app.guardrails import (
    MAX_ATTRIBUTES_BYTES,
    MAX_ATTRIBUTES_KEYS,
    MAX_FIELD_SCHEMA_BYTES,
    MAX_FIELD_SCHEMA_ITEMS,
    validate_json_byte_size,
)

HEX_COLOR_RE = re.compile(r"^#[0-9A-Fa-f]{6}$")

GeometryTypeLiteral = Literal["Point", "LineString", "Polygon"]
AssetStatusLiteral = Literal["active", "needs_repair", "out_of_service", "retired"]
FieldTypeLiteral = Literal["text", "number", "boolean", "date"]
WorkOrderStatusLiteral = Literal["open", "in_progress", "completed", "cancelled"]
WorkOrderPriorityLiteral = Literal["low", "medium", "high", "critical"]

PERMISSION_COLUMN_MAP: dict[str, str] = {
    "users:manage": "can_manage_users",
    "roles:manage": "can_manage_roles",
    "asset_types:manage": "can_manage_asset_types",
    "assets:write": "can_write_assets",
    "inspections:create": "can_create_inspections",
    "work_orders:manage": "can_manage_work_orders",
    "data:export": "can_export_data",
}


def booleans_to_permissions(row: dict[str, Any]) -> list[str]:
    """Derive permission key list from flat boolean columns on `public.roles`."""
    return [
        perm_key
        for perm_key, col_name in PERMISSION_COLUMN_MAP.items()
        if bool(row.get(col_name))
    ]


def _validate_optional_password(value: str | None) -> str | None:
    if value is None or value.strip() == "":
        return None
    if len(value) < 8:
        raise ValueError("Password must be at least 8 characters long")
    if len(value) > 128:
        raise ValueError("Password must not exceed 128 characters")
    return value


def _validate_attributes_payload(value: dict[str, Any]) -> dict[str, Any]:
    if len(value) > MAX_ATTRIBUTES_KEYS:
        raise ValueError(
            f"attributes cannot exceed {MAX_ATTRIBUTES_KEYS} keys"
        )
    validate_json_byte_size(value, MAX_ATTRIBUTES_BYTES, "attributes")
    return value


# ---------------------------------------------------------------------------
# Asset Types
# ---------------------------------------------------------------------------


class FieldSchemaItem(BaseModel):
    key: str = Field(..., max_length=64)
    label: str = Field(..., max_length=100)
    type: FieldTypeLiteral = "text"
    required: bool = False

    @field_validator("key", "label")
    @classmethod
    def validate_non_empty(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Field key and label must not be empty")
        return cleaned


def _validate_field_schema(items: list[FieldSchemaItem]) -> list[FieldSchemaItem]:
    if len(items) > MAX_FIELD_SCHEMA_ITEMS:
        raise ValueError(
            f"field_schema cannot exceed {MAX_FIELD_SCHEMA_ITEMS} fields"
        )
    seen: set[str] = set()
    for item in items:
        lowered = item.key.lower()
        if lowered in seen:
            raise ValueError(f"Duplicate custom field key: '{item.key}'")
        seen.add(lowered)
    validate_json_byte_size(
        [item.model_dump() for item in items],
        MAX_FIELD_SCHEMA_BYTES,
        "field_schema",
    )
    return items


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


class AssetTypeCreate(BaseModel):
    code: str = Field(..., max_length=64)
    label: str = Field(..., max_length=120)
    description: str | None = Field(None, max_length=500)
    geometry_type: GeometryTypeLiteral = "Point"
    color: str = "#3b82f6"
    field_schema: list[FieldSchemaItem] = Field(default_factory=list)
    is_active: bool = True

    @field_validator("code")
    @classmethod
    def normalize_code(cls, value: str) -> str:
        cleaned = re.sub(r"[^A-Z0-9_]+", "_", value.strip().upper()).strip("_")
        if not cleaned:
            raise ValueError("code must contain at least one letter or digit")
        return cleaned

    @field_validator("label")
    @classmethod
    def normalize_label(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("label must not be empty")
        return cleaned

    @field_validator("color")
    @classmethod
    def validate_hex_color(cls, value: str) -> str:
        cleaned = value.strip().lower()
        if not HEX_COLOR_RE.match(cleaned):
            raise ValueError("color must be a 6-digit hex string like #0ea5e9")
        return cleaned

    @field_validator("field_schema")
    @classmethod
    def check_unique_keys(cls, items: list[FieldSchemaItem]) -> list[FieldSchemaItem]:
        return _validate_field_schema(items)


class AssetTypeUpdate(BaseModel):
    code: str | None = Field(None, max_length=64)
    label: str | None = Field(None, max_length=120)
    description: str | None = Field(None, max_length=500)
    geometry_type: GeometryTypeLiteral | None = None
    color: str | None = None
    field_schema: list[FieldSchemaItem] | None = None
    is_active: bool | None = None

    @field_validator("code")
    @classmethod
    def normalize_optional_code(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = re.sub(r"[^A-Z0-9_]+", "_", value.strip().upper()).strip("_")
        if not cleaned:
            raise ValueError("code must contain at least one letter or digit")
        return cleaned

    @field_validator("label")
    @classmethod
    def normalize_optional_label(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("label must not be empty")
        return cleaned

    @field_validator("color")
    @classmethod
    def validate_optional_color(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip().lower()
        if not HEX_COLOR_RE.match(cleaned):
            raise ValueError("color must be a 6-digit hex string like #0ea5e9")
        return cleaned

    @field_validator("field_schema")
    @classmethod
    def check_optional_unique_keys(
        cls, items: list[FieldSchemaItem] | None
    ) -> list[FieldSchemaItem] | None:
        if items is None:
            return None
        return _validate_field_schema(items)


# ---------------------------------------------------------------------------
# Assets, Inspections & Work Orders
# ---------------------------------------------------------------------------


def _extract_point_coords(
    longitude: float | None,
    latitude: float | None,
    geometry: dict[str, Any] | None,
) -> tuple[float, float] | None:
    if longitude is not None or latitude is not None:
        if longitude is None or latitude is None:
            raise ValueError("Both longitude and latitude must be provided together")
        return float(longitude), float(latitude)

    if geometry is not None:
        if geometry.get("type") != "Point":
            raise ValueError("geometry.type must be 'Point' for v0 assets")
        coords = geometry.get("coordinates")
        if (
            not isinstance(coords, (list, tuple))
            or len(coords) < 2
            or isinstance(coords[0], bool)
            or isinstance(coords[1], bool)
            or not isinstance(coords[0], (int, float))
            or not isinstance(coords[1], (int, float))
        ):
            raise ValueError("geometry.coordinates must be [longitude, latitude]")
        lon, lat = float(coords[0]), float(coords[1])
        if not (-180.0 <= lon <= 180.0 and -90.0 <= lat <= 90.0):
            raise ValueError("geometry.coordinates out of WGS84 range")
        return lon, lat

    return None


class AssetCreate(BaseModel):
    asset_tag: str | None = Field(None, max_length=64)
    asset_type_id: UUID
    name: str = Field(..., max_length=160)
    status: AssetStatusLiteral = "active"
    condition_score: int | None = Field(None, ge=1, le=5)
    install_date: date | None = None
    attributes: dict[str, Any] = Field(default_factory=dict)
    longitude: float | None = Field(None, ge=-180.0, le=180.0)
    latitude: float | None = Field(None, ge=-90.0, le=90.0)
    geometry: dict[str, Any] | None = None

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("name must not be empty")
        return cleaned

    @field_validator("attributes")
    @classmethod
    def validate_attributes(cls, value: dict[str, Any]) -> dict[str, Any]:
        return _validate_attributes_payload(value)

    @model_validator(mode="after")
    def ensure_coordinates(self) -> "AssetCreate":
        coords = _extract_point_coords(self.longitude, self.latitude, self.geometry)
        if coords is None:
            raise ValueError(
                "Provide either (longitude, latitude) or a GeoJSON Point geometry"
            )
        self.longitude, self.latitude = coords
        return self


class AssetUpdate(BaseModel):
    asset_tag: str | None = Field(None, max_length=64)
    asset_type_id: UUID | None = None
    name: str | None = Field(None, max_length=160)
    status: AssetStatusLiteral | None = None
    condition_score: int | None = Field(None, ge=1, le=5)
    install_date: date | None = None
    attributes: dict[str, Any] | None = None
    longitude: float | None = Field(None, ge=-180.0, le=180.0)
    latitude: float | None = Field(None, ge=-90.0, le=90.0)
    geometry: dict[str, Any] | None = None

    @field_validator("name")
    @classmethod
    def validate_optional_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("name must not be empty")
        return cleaned

    @field_validator("attributes")
    @classmethod
    def validate_optional_attributes(
        cls, value: dict[str, Any] | None
    ) -> dict[str, Any] | None:
        if value is None:
            return None
        return _validate_attributes_payload(value)

    @model_validator(mode="after")
    def normalize_optional_coordinates(self) -> "AssetUpdate":
        coords = _extract_point_coords(self.longitude, self.latitude, self.geometry)
        if coords is not None:
            self.longitude, self.latitude = coords
        return self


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


class AssetInspectionCreate(BaseModel):
    condition_score: int = Field(..., ge=1, le=5)
    inspector_name: str | None = Field(None, max_length=120)
    notes: str | None = Field(None, max_length=2000)
    inspected_at: datetime | None = None

    @field_validator("inspector_name", "notes")
    @classmethod
    def clean_optional_text(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None


class InspectionCreate(AssetInspectionCreate):
    asset_id: UUID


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


class WorkOrderCreate(BaseModel):
    asset_id: UUID
    inspection_id: UUID | None = None
    title: str = Field(..., min_length=1, max_length=200)
    description: str | None = Field(None, max_length=2000)
    priority: WorkOrderPriorityLiteral = "medium"
    status: WorkOrderStatusLiteral = "open"
    estimated_cost: float | None = Field(None, ge=0, le=10_000_000)
    due_date: date | None = None

    @field_validator("title")
    @classmethod
    def validate_title(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("title must not be empty")
        return cleaned

    @field_validator("description")
    @classmethod
    def clean_description(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None


class WorkOrderUpdate(BaseModel):
    inspection_id: UUID | None = None
    title: str | None = Field(None, min_length=1, max_length=200)
    description: str | None = Field(None, max_length=2000)
    priority: WorkOrderPriorityLiteral | None = None
    status: WorkOrderStatusLiteral | None = None
    estimated_cost: float | None = Field(None, ge=0, le=10_000_000)
    due_date: date | None = None
    completed_at: datetime | None = None

    @field_validator("title")
    @classmethod
    def validate_optional_title(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("title must not be empty")
        return cleaned

    @field_validator("description")
    @classmethod
    def clean_optional_description(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None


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


# ---------------------------------------------------------------------------
# Roles & Users (RBAC)
# ---------------------------------------------------------------------------


class RoleOut(BaseModel):
    id: UUID
    code: str
    name: str
    description: str = ""
    is_system: bool
    can_manage_users: bool = False
    can_manage_roles: bool = False
    can_manage_asset_types: bool = False
    can_write_assets: bool = False
    can_create_inspections: bool = False
    can_manage_work_orders: bool = False
    can_export_data: bool = False
    permissions: list[str] = Field(default_factory=list)
    user_count: int = 0
    created_at: datetime
    updated_at: datetime


def _validate_permission_keys(perms: list[str] | None) -> list[str] | None:
    if perms is None:
        return None
    unknown = [p for p in perms if p not in PERMISSION_COLUMN_MAP]
    if unknown:
        allowed = ", ".join(PERMISSION_COLUMN_MAP.keys())
        raise ValueError(
            f"Unknown permission(s): {', '.join(unknown)}. Allowed: {allowed}"
        )
    return list(dict.fromkeys(perms))


class RoleCreate(BaseModel):
    code: str = Field(..., max_length=64)
    name: str = Field(..., max_length=100)
    description: str = Field("", max_length=500)
    permissions: list[str] | None = None
    can_manage_users: bool = False
    can_manage_roles: bool = False
    can_manage_asset_types: bool = False
    can_write_assets: bool = False
    can_create_inspections: bool = False
    can_manage_work_orders: bool = False
    can_export_data: bool = False

    @field_validator("code")
    @classmethod
    def normalize_role_code(cls, value: str) -> str:
        cleaned = re.sub(r"[^A-Z0-9_]+", "_", value.strip().upper()).strip("_")
        if not cleaned:
            raise ValueError("code must contain at least one letter or digit")
        return cleaned

    @field_validator("name")
    @classmethod
    def normalize_role_name(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("name must not be empty")
        return cleaned

    @field_validator("permissions")
    @classmethod
    def validate_perms(cls, value: list[str] | None) -> list[str] | None:
        return _validate_permission_keys(value)


class RoleUpdate(BaseModel):
    code: str | None = Field(None, max_length=64)
    name: str | None = Field(None, max_length=100)
    description: str | None = Field(None, max_length=500)
    permissions: list[str] | None = None
    can_manage_users: bool | None = None
    can_manage_roles: bool | None = None
    can_manage_asset_types: bool | None = None
    can_write_assets: bool | None = None
    can_create_inspections: bool | None = None
    can_manage_work_orders: bool | None = None
    can_export_data: bool | None = None

    @field_validator("code")
    @classmethod
    def normalize_optional_role_code(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = re.sub(r"[^A-Z0-9_]+", "_", value.strip().upper()).strip("_")
        if not cleaned:
            raise ValueError("code must contain at least one letter or digit")
        return cleaned

    @field_validator("name")
    @classmethod
    def normalize_optional_role_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("name must not be empty")
        return cleaned

    @field_validator("permissions")
    @classmethod
    def validate_optional_perms(cls, value: list[str] | None) -> list[str] | None:
        return _validate_permission_keys(value)


class UserRoleSummaryOut(BaseModel):
    id: UUID
    code: str
    name: str


class UserOut(BaseModel):
    id: UUID
    full_name: str
    email: str
    is_active: bool
    role_ids: list[UUID] = Field(default_factory=list)
    roles: list[UserRoleSummaryOut] = Field(default_factory=list)
    created_at: datetime
    updated_at: datetime


class UserCreate(BaseModel):
    full_name: str = Field(..., max_length=120)
    email: str = Field(..., max_length=254)
    is_active: bool = True
    role_ids: list[UUID] = Field(default_factory=list, max_length=20)
    password: str | None = Field(None, max_length=128)

    @field_validator("full_name")
    @classmethod
    def validate_full_name(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("full_name must not be empty")
        return cleaned

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str) -> str:
        cleaned = value.strip().lower()
        if "@" not in cleaned or cleaned.startswith("@") or cleaned.endswith("@"):
            raise ValueError("A valid email address is required")
        return cleaned

    @field_validator("password")
    @classmethod
    def validate_password(cls, value: str | None) -> str | None:
        return _validate_optional_password(value)


class UserUpdate(BaseModel):
    full_name: str | None = Field(None, max_length=120)
    email: str | None = Field(None, max_length=254)
    is_active: bool | None = None
    role_ids: list[UUID] | None = Field(None, max_length=20)
    password: str | None = Field(None, max_length=128)

    @field_validator("full_name")
    @classmethod
    def validate_optional_full_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("full_name must not be empty")
        return cleaned

    @field_validator("email")
    @classmethod
    def normalize_optional_email(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip().lower()
        if "@" not in cleaned or cleaned.startswith("@") or cleaned.endswith("@"):
            raise ValueError("A valid email address is required")
        return cleaned

    @field_validator("password")
    @classmethod
    def validate_optional_password(cls, value: str | None) -> str | None:
        return _validate_optional_password(value)


class UserRoleAssignment(BaseModel):
    role_ids: list[UUID] = Field(default_factory=list, max_length=20)


# ---------------------------------------------------------------------------
# Authentication
# ---------------------------------------------------------------------------


class LoginRequest(BaseModel):
    email: str = Field(..., max_length=254)
    password: str = Field(..., min_length=1, max_length=128)

    @field_validator("email")
    @classmethod
    def normalize_login_email(cls, value: str) -> str:
        cleaned = value.strip().lower()
        if "@" not in cleaned or cleaned.startswith("@") or cleaned.endswith("@"):
            raise ValueError("A valid email address is required")
        return cleaned


class AuthUserOut(BaseModel):
    id: UUID
    full_name: str
    email: str
    is_active: bool
    role_ids: list[UUID] = Field(default_factory=list)
    roles: list[UserRoleSummaryOut] = Field(default_factory=list)
    permissions: list[str] = Field(default_factory=list)


class LoginResponse(BaseModel):
    access_token: str
    token_type: Literal["bearer"] = "bearer"
    expires_in: int
    user: AuthUserOut


# ---------------------------------------------------------------------------
# Metrics
# ---------------------------------------------------------------------------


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
