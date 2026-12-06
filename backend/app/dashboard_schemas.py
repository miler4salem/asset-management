from datetime import date, datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field, field_validator, model_validator

from app.guardrails import MAX_FILTER_CONFIG_BYTES, validate_json_byte_size
from app.schemas import UserDomainOut, _clean_optional_text, _normalize_non_empty

SavedSearchModuleLiteral = Literal["operations", "permits"]
SavedSearchEntityLiteral = Literal[
    "work_orders",
    "inspections",
    "permits",
    "permit_tasks",
]

_MODULE_ENTITIES: dict[str, set[str]] = {
    "operations": {"work_orders", "inspections"},
    "permits": {"permits", "permit_tasks"},
}


class SavedSearchFilterConfig(BaseModel):
    status: list[str] | None = Field(None, max_length=20)
    priority: list[str] | None = Field(None, max_length=10)
    overdue: bool | None = None
    assigned_to: str | None = Field(None, max_length=64)
    has_asset: bool | None = None
    unpaid_required: bool | None = None
    permit_subtype_id: UUID | None = None
    search: str | None = Field(None, max_length=120)

    @field_validator("assigned_to", "search")
    @classmethod
    def clean_opt_str(cls, value: str | None) -> str | None:
        return _clean_optional_text(value)


class SavedSearchOut(BaseModel):
    id: UUID
    domain_id: UUID
    module: SavedSearchModuleLiteral
    entity_type: SavedSearchEntityLiteral
    name: str
    description: str | None = None
    filter_config: SavedSearchFilterConfig = Field(
        default_factory=SavedSearchFilterConfig
    )
    is_shared: bool = False
    created_by: UUID | None = None
    show_on_dashboard: bool = True
    sort_order: int = 0
    created_at: datetime
    updated_at: datetime


class SavedSearchCreate(BaseModel):
    module: SavedSearchModuleLiteral
    entity_type: SavedSearchEntityLiteral
    name: str = Field(..., max_length=120)
    description: str | None = Field(None, max_length=300)
    filter_config: SavedSearchFilterConfig = Field(
        default_factory=SavedSearchFilterConfig
    )
    is_shared: bool = False
    show_on_dashboard: bool = True
    sort_order: int = Field(0, ge=-1000, le=10000)

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str) -> str:
        return _normalize_non_empty(value, "name")

    @field_validator("description")
    @classmethod
    def clean_desc(cls, value: str | None) -> str | None:
        return _clean_optional_text(value)

    @field_validator("filter_config")
    @classmethod
    def validate_filter_size(
        cls, value: SavedSearchFilterConfig
    ) -> SavedSearchFilterConfig:
        validate_json_byte_size(
            value.model_dump(mode="json", exclude_none=True),
            MAX_FILTER_CONFIG_BYTES,
            "filter_config",
        )
        return value

    @model_validator(mode="after")
    def validate_module_entity(self) -> "SavedSearchCreate":
        allowed = _MODULE_ENTITIES.get(self.module, set())
        if self.entity_type not in allowed:
            raise ValueError(
                f"entity_type '{self.entity_type}' is not valid for module '{self.module}'"
            )
        return self


class SavedSearchUpdate(BaseModel):
    name: str | None = Field(None, max_length=120)
    description: str | None = Field(None, max_length=300)
    filter_config: SavedSearchFilterConfig | None = None
    is_shared: bool | None = None
    show_on_dashboard: bool | None = None
    sort_order: int | None = Field(None, ge=-1000, le=10000)

    @field_validator("name")
    @classmethod
    def validate_opt_name(cls, value: str | None) -> str | None:
        return None if value is None else _normalize_non_empty(value, "name")

    @field_validator("description")
    @classmethod
    def clean_opt_desc(cls, value: str | None) -> str | None:
        return _clean_optional_text(value)

    @field_validator("filter_config")
    @classmethod
    def validate_opt_filter_size(
        cls, value: SavedSearchFilterConfig | None
    ) -> SavedSearchFilterConfig | None:
        if value is None:
            return None
        validate_json_byte_size(
            value.model_dump(mode="json", exclude_none=True),
            MAX_FILTER_CONFIG_BYTES,
            "filter_config",
        )
        return value


class DashboardCardOut(BaseModel):
    saved_search: SavedSearchOut
    count: int = 0


class AssignedItemOut(BaseModel):
    id: UUID
    entity_type: SavedSearchEntityLiteral
    title: str
    subtitle: str | None = None
    status: str
    priority: str | None = None
    due_date: date | None = None
    is_overdue: bool = False
    asset_id: UUID | None = None
    permit_id: UUID | None = None


class OperationsDashboardOut(BaseModel):
    domain: UserDomainOut | None = None
    cards: list[DashboardCardOut] = Field(default_factory=list)
    assigned_to_me: list[AssignedItemOut] = Field(default_factory=list)
    counts: dict[str, int] = Field(default_factory=dict)


class PermitsDashboardOut(BaseModel):
    domain: UserDomainOut | None = None
    cards: list[DashboardCardOut] = Field(default_factory=list)
    assigned_to_me: list[AssignedItemOut] = Field(default_factory=list)
    counts: dict[str, int] = Field(default_factory=dict)
