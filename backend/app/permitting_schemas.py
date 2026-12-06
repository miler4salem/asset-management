from datetime import date, datetime
import re
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, Field, field_validator, model_validator

from app.schemas import _clean_optional_text, _normalize_code, _normalize_non_empty

PREFIX_RE = re.compile(r"^[A-Za-z0-9]{2,12}$")

AuditActionLiteral = Literal["INSERT", "UPDATE", "DELETE"]
FeeCalculationTypeLiteral = Literal["flat", "per_sqft", "percentage"]
PartyTypeLiteral = Literal["individual", "organization"]
LicenseStatusLiteral = Literal["active", "expired", "suspended"]
HolderRoleLiteral = Literal["primary_holder", "qualifier", "authorized_agent"]
PermitPartyRoleLiteral = Literal[
    "applicant",
    "owner",
    "contractor",
    "design_professional",
]
PermitStatusLiteral = Literal[
    "draft",
    "submitted",
    "in_review",
    "approved",
    "issued",
    "expired",
    "closed",
    "cancelled",
]
PermitTaskStatusLiteral = Literal[
    "pending",
    "in_progress",
    "approved",
    "revisions_required",
    "waived",
]
PermitFeeStatusLiteral = Literal["unpaid", "paid", "waived"]
PaymentMethodLiteral = Literal["cash", "check", "card", "ach", "online", "other"]


def _normalize_prefix(value: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9]+", "", value.strip().upper())
    if not PREFIX_RE.match(cleaned):
        raise ValueError("prefix must be 2 to 12 alphanumeric characters")
    return cleaned


# ---------------------------------------------------------------------------
# Unified Audit Log
# ---------------------------------------------------------------------------


class AuditLogOut(BaseModel):
    id: int
    schema_name: str
    table_name: str
    record_id: str | None = None
    action: AuditActionLiteral
    changed_by: UUID | None = None
    changed_by_name: str | None = None
    changed_by_email: str | None = None
    domain_id: UUID | None = None
    changed_at: datetime
    old_data: dict[str, Any] | None = None
    new_data: dict[str, Any] | None = None


class AuditLogListOut(BaseModel):
    items: list[AuditLogOut]
    total: int
    limit: int
    offset: int


# ---------------------------------------------------------------------------
# Permitting Configuration: Types, Subtypes, Task Templates & Fee Schedules
# ---------------------------------------------------------------------------


class PermitTypeOut(BaseModel):
    id: UUID
    code: str
    name: str
    description: str | None = None
    is_active: bool
    subtype_count: int = 0
    created_at: datetime
    updated_at: datetime


class PermitTypeCreate(BaseModel):
    code: str = Field(..., max_length=64)
    name: str = Field(..., max_length=120)
    description: str | None = Field(None, max_length=500)
    is_active: bool = True

    @field_validator("code")
    @classmethod
    def norm_code(cls, value: str) -> str:
        return _normalize_code(value)

    @field_validator("name")
    @classmethod
    def norm_name(cls, value: str) -> str:
        return _normalize_non_empty(value, "name")

    @field_validator("description")
    @classmethod
    def clean_desc(cls, value: str | None) -> str | None:
        return _clean_optional_text(value)


class PermitTypeUpdate(BaseModel):
    code: str | None = Field(None, max_length=64)
    name: str | None = Field(None, max_length=120)
    description: str | None = Field(None, max_length=500)
    is_active: bool | None = None

    @field_validator("code")
    @classmethod
    def norm_opt_code(cls, value: str | None) -> str | None:
        return None if value is None else _normalize_code(value)

    @field_validator("name")
    @classmethod
    def norm_opt_name(cls, value: str | None) -> str | None:
        return None if value is None else _normalize_non_empty(value, "name")

    @field_validator("description")
    @classmethod
    def clean_opt_desc(cls, value: str | None) -> str | None:
        return _clean_optional_text(value)


class WorkflowTaskTemplateOut(BaseModel):
    id: UUID
    permit_subtype_id: UUID
    step_order: int
    task_name: str
    assigned_role_code: str | None = None
    is_blocking: bool
    default_due_days: int | None = None
    is_active: bool
    created_at: datetime
    updated_at: datetime


class WorkflowTaskTemplateCreate(BaseModel):
    step_order: int = Field(1, ge=1, le=100)
    task_name: str = Field(..., max_length=160)
    assigned_role_code: str | None = Field(None, max_length=64)
    is_blocking: bool = True
    default_due_days: int | None = Field(None, ge=1, le=365)
    is_active: bool = True

    @field_validator("task_name")
    @classmethod
    def norm_task_name(cls, value: str) -> str:
        return _normalize_non_empty(value, "task_name")

    @field_validator("assigned_role_code")
    @classmethod
    def clean_role(cls, value: str | None) -> str | None:
        cleaned = _clean_optional_text(value)
        return None if cleaned is None else _normalize_code(cleaned)


class WorkflowTaskTemplateUpdate(BaseModel):
    step_order: int | None = Field(None, ge=1, le=100)
    task_name: str | None = Field(None, max_length=160)
    assigned_role_code: str | None = Field(None, max_length=64)
    is_blocking: bool | None = None
    default_due_days: int | None = Field(None, ge=1, le=365)
    is_active: bool | None = None

    @field_validator("task_name")
    @classmethod
    def norm_opt_task_name(cls, value: str | None) -> str | None:
        return None if value is None else _normalize_non_empty(value, "task_name")

    @field_validator("assigned_role_code")
    @classmethod
    def clean_opt_role(cls, value: str | None) -> str | None:
        cleaned = _clean_optional_text(value)
        return None if cleaned is None else _normalize_code(cleaned)


class FeeScheduleOut(BaseModel):
    id: UUID
    permit_subtype_id: UUID
    fee_code: str
    description: str
    calculation_type: FeeCalculationTypeLiteral
    base_amount: float
    is_required: bool
    is_active: bool
    created_at: datetime
    updated_at: datetime


class FeeScheduleCreate(BaseModel):
    fee_code: str = Field(..., max_length=64)
    description: str = Field(..., max_length=200)
    calculation_type: FeeCalculationTypeLiteral = "flat"
    base_amount: float = Field(..., ge=0, le=1_000_000)
    is_required: bool = True
    is_active: bool = True

    @field_validator("fee_code")
    @classmethod
    def norm_fee_code(cls, value: str) -> str:
        return _normalize_code(value)

    @field_validator("description")
    @classmethod
    def norm_fee_desc(cls, value: str) -> str:
        return _normalize_non_empty(value, "description")


class FeeScheduleUpdate(BaseModel):
    fee_code: str | None = Field(None, max_length=64)
    description: str | None = Field(None, max_length=200)
    calculation_type: FeeCalculationTypeLiteral | None = None
    base_amount: float | None = Field(None, ge=0, le=1_000_000)
    is_required: bool | None = None
    is_active: bool | None = None

    @field_validator("fee_code")
    @classmethod
    def norm_opt_fee_code(cls, value: str | None) -> str | None:
        return None if value is None else _normalize_code(value)

    @field_validator("description")
    @classmethod
    def norm_opt_fee_desc(cls, value: str | None) -> str | None:
        return None if value is None else _normalize_non_empty(value, "description")


class PermitSubtypeOut(BaseModel):
    id: UUID
    permit_type_id: UUID
    permit_type_code: str
    permit_type_name: str
    code: str
    name: str
    prefix: str
    description: str | None = None
    default_expiration_days: int
    requires_licensed_contractor: bool
    requires_design_professional: bool
    is_active: bool
    task_template_count: int = 0
    fee_schedule_count: int = 0
    permit_count: int = 0
    created_at: datetime
    updated_at: datetime


class PermitSubtypeCreate(BaseModel):
    permit_type_id: UUID
    code: str = Field(..., max_length=64)
    name: str = Field(..., max_length=120)
    prefix: str = Field(..., max_length=12)
    description: str | None = Field(None, max_length=500)
    default_expiration_days: int = Field(180, ge=1, le=3650)
    requires_licensed_contractor: bool = False
    requires_design_professional: bool = False
    is_active: bool = True

    @field_validator("code")
    @classmethod
    def norm_sub_code(cls, value: str) -> str:
        return _normalize_code(value)

    @field_validator("name")
    @classmethod
    def norm_sub_name(cls, value: str) -> str:
        return _normalize_non_empty(value, "name")

    @field_validator("prefix")
    @classmethod
    def norm_sub_prefix(cls, value: str) -> str:
        return _normalize_prefix(value)

    @field_validator("description")
    @classmethod
    def clean_sub_desc(cls, value: str | None) -> str | None:
        return _clean_optional_text(value)


class PermitSubtypeUpdate(BaseModel):
    permit_type_id: UUID | None = None
    code: str | None = Field(None, max_length=64)
    name: str | None = Field(None, max_length=120)
    prefix: str | None = Field(None, max_length=12)
    description: str | None = Field(None, max_length=500)
    default_expiration_days: int | None = Field(None, ge=1, le=3650)
    requires_licensed_contractor: bool | None = None
    requires_design_professional: bool | None = None
    is_active: bool | None = None

    @field_validator("code")
    @classmethod
    def norm_opt_sub_code(cls, value: str | None) -> str | None:
        return None if value is None else _normalize_code(value)

    @field_validator("name")
    @classmethod
    def norm_opt_sub_name(cls, value: str | None) -> str | None:
        return None if value is None else _normalize_non_empty(value, "name")

    @field_validator("prefix")
    @classmethod
    def norm_opt_sub_prefix(cls, value: str | None) -> str | None:
        return None if value is None else _normalize_prefix(value)

    @field_validator("description")
    @classmethod
    def clean_opt_sub_desc(cls, value: str | None) -> str | None:
        return _clean_optional_text(value)


# ---------------------------------------------------------------------------
# Parties & Licenses
# ---------------------------------------------------------------------------


class PersonOut(BaseModel):
    id: UUID
    party_type: PartyTypeLiteral
    full_name: str | None = None
    organization_name: str | None = None
    display_name: str
    email: str | None = None
    phone: str | None = None
    mailing_address: str | None = None
    license_count: int = 0
    created_at: datetime
    updated_at: datetime


class PersonCreate(BaseModel):
    party_type: PartyTypeLiteral = "individual"
    full_name: str | None = Field(None, max_length=140)
    organization_name: str | None = Field(None, max_length=160)
    email: str | None = Field(None, max_length=254)
    phone: str | None = Field(None, max_length=40)
    mailing_address: str | None = Field(None, max_length=300)

    @field_validator(
        "full_name",
        "organization_name",
        "email",
        "phone",
        "mailing_address",
    )
    @classmethod
    def clean_fields(cls, value: str | None) -> str | None:
        return _clean_optional_text(value)

    @model_validator(mode="after")
    def validate_party_name(self) -> "PersonCreate":
        if not self.full_name and not self.organization_name:
            raise ValueError(
                "Either full_name or organization_name must be provided"
            )
        return self


class PersonUpdate(BaseModel):
    party_type: PartyTypeLiteral | None = None
    full_name: str | None = Field(None, max_length=140)
    organization_name: str | None = Field(None, max_length=160)
    email: str | None = Field(None, max_length=254)
    phone: str | None = Field(None, max_length=40)
    mailing_address: str | None = Field(None, max_length=300)

    @field_validator(
        "full_name",
        "organization_name",
        "email",
        "phone",
        "mailing_address",
    )
    @classmethod
    def clean_opt_fields(cls, value: str | None) -> str | None:
        return _clean_optional_text(value)


class LicenseOut(BaseModel):
    id: UUID
    license_number: str
    license_type: str
    issuing_authority: str | None = None
    issued_date: date | None = None
    expiration_date: date
    status: LicenseStatusLiteral
    is_currently_valid: bool
    holder_count: int = 0
    created_at: datetime
    updated_at: datetime


class LicenseCreate(BaseModel):
    license_number: str = Field(..., max_length=80)
    license_type: str = Field(..., max_length=120)
    issuing_authority: str | None = Field(None, max_length=160)
    issued_date: date | None = None
    expiration_date: date
    status: LicenseStatusLiteral = "active"

    @field_validator("license_number", "license_type")
    @classmethod
    def norm_req_license(cls, value: str) -> str:
        return _normalize_non_empty(value, "license field")

    @field_validator("issuing_authority")
    @classmethod
    def clean_authority(cls, value: str | None) -> str | None:
        return _clean_optional_text(value)


class LicenseUpdate(BaseModel):
    license_number: str | None = Field(None, max_length=80)
    license_type: str | None = Field(None, max_length=120)
    issuing_authority: str | None = Field(None, max_length=160)
    issued_date: date | None = None
    expiration_date: date | None = None
    status: LicenseStatusLiteral | None = None

    @field_validator("license_number", "license_type")
    @classmethod
    def norm_opt_license(cls, value: str | None) -> str | None:
        return None if value is None else _normalize_non_empty(value, "license field")

    @field_validator("issuing_authority")
    @classmethod
    def clean_opt_authority(cls, value: str | None) -> str | None:
        return _clean_optional_text(value)


class PersonLicenseOut(BaseModel):
    id: UUID
    person_id: UUID
    person_display_name: str
    party_type: PartyTypeLiteral
    license_id: UUID
    license_number: str
    license_type: str
    license_status: LicenseStatusLiteral
    expiration_date: date
    is_currently_valid: bool
    holder_role: HolderRoleLiteral
    effective_date: date
    end_date: date | None = None
    created_at: datetime
    updated_at: datetime


class PersonLicenseCreate(BaseModel):
    person_id: UUID
    license_id: UUID
    holder_role: HolderRoleLiteral = "primary_holder"
    effective_date: date | None = None
    end_date: date | None = None


class PersonLicenseUpdate(BaseModel):
    holder_role: HolderRoleLiteral | None = None
    effective_date: date | None = None
    end_date: date | None = None


# ---------------------------------------------------------------------------
# Permits, Workflow Tasks, Parties, Fees & Payments
# ---------------------------------------------------------------------------


class PermitBalanceOut(BaseModel):
    permit_id: UUID
    total_assessed: float = 0.0
    total_waived: float = 0.0
    required_assessed: float = 0.0
    total_paid: float = 0.0
    balance_due: float = 0.0
    unpaid_required_count: int = 0


class PermitPersonOut(BaseModel):
    id: UUID
    permit_id: UUID
    person_id: UUID
    party_type: PartyTypeLiteral
    display_name: str
    email: str | None = None
    phone: str | None = None
    party_role: PermitPartyRoleLiteral
    person_license_id: UUID | None = None
    license_number: str | None = None
    license_type: str | None = None
    license_status: LicenseStatusLiteral | None = None
    license_expiration_date: date | None = None
    holder_role: HolderRoleLiteral | None = None
    license_currently_valid: bool | None = None
    created_at: datetime


class PermitPersonCreate(BaseModel):
    person_id: UUID
    party_role: PermitPartyRoleLiteral
    person_license_id: UUID | None = None


class PermitTaskOut(BaseModel):
    id: UUID
    permit_id: UUID
    template_id: UUID | None = None
    step_order: int
    task_name: str
    assigned_role_code: str | None = None
    assigned_user_id: UUID | None = None
    assigned_user_name: str | None = None
    is_blocking: bool
    status: PermitTaskStatusLiteral
    due_date: date | None = None
    completed_at: datetime | None = None
    review_notes: str | None = None
    created_at: datetime
    updated_at: datetime


class PermitTaskUpdate(BaseModel):
    status: PermitTaskStatusLiteral | None = None
    assigned_user_id: UUID | None = None
    due_date: date | None = None
    review_notes: str | None = Field(None, max_length=2000)

    @field_validator("review_notes")
    @classmethod
    def clean_notes(cls, value: str | None) -> str | None:
        return _clean_optional_text(value)


class PermitFeeOut(BaseModel):
    id: UUID
    permit_id: UUID
    fee_schedule_id: UUID | None = None
    fee_code: str | None = None
    description: str
    amount_assessed: float
    is_required: bool
    status: PermitFeeStatusLiteral
    created_at: datetime
    updated_at: datetime


class PermitFeeCreate(BaseModel):
    fee_code: str | None = Field(None, max_length=64)
    description: str = Field(..., max_length=200)
    amount_assessed: float = Field(..., ge=0, le=1_000_000)
    is_required: bool = True

    @field_validator("fee_code")
    @classmethod
    def clean_code(cls, value: str | None) -> str | None:
        cleaned = _clean_optional_text(value)
        return None if cleaned is None else _normalize_code(cleaned)

    @field_validator("description")
    @classmethod
    def norm_desc(cls, value: str) -> str:
        return _normalize_non_empty(value, "description")


class PermitFeeUpdate(BaseModel):
    status: PermitFeeStatusLiteral | None = None
    description: str | None = Field(None, max_length=200)
    amount_assessed: float | None = Field(None, ge=0, le=1_000_000)
    is_required: bool | None = None

    @field_validator("description")
    @classmethod
    def norm_opt_desc(cls, value: str | None) -> str | None:
        return None if value is None else _normalize_non_empty(value, "description")


class PermitPaymentOut(BaseModel):
    id: UUID
    permit_id: UUID
    amount_paid: float
    payment_method: PaymentMethodLiteral
    reference_number: str | None = None
    paid_at: datetime
    received_by: UUID | None = None
    received_by_name: str | None = None
    notes: str | None = None
    created_at: datetime


class PermitPaymentCreate(BaseModel):
    amount_paid: float = Field(..., gt=0, le=1_000_000)
    payment_method: PaymentMethodLiteral = "check"
    reference_number: str | None = Field(None, max_length=100)
    paid_at: datetime | None = None
    notes: str | None = Field(None, max_length=500)

    @field_validator("reference_number", "notes")
    @classmethod
    def clean_pay_text(cls, value: str | None) -> str | None:
        return _clean_optional_text(value)


class PermitSummaryOut(BaseModel):
    id: UUID
    permit_number: str
    permit_subtype_id: UUID
    permit_subtype_code: str
    permit_subtype_name: str
    permit_type_id: UUID
    permit_type_code: str
    permit_type_name: str
    requires_licensed_contractor: bool
    requires_design_professional: bool
    asset_id: UUID | None = None
    asset_tag: str | None = None
    asset_name: str | None = None
    title: str
    description: str | None = None
    site_address: str | None = None
    mapbox_place_name: str | None = None
    mapbox_feature_id: str | None = None
    longitude: float | None = None
    latitude: float | None = None
    square_footage: float | None = None
    valuation: float | None = None
    status: PermitStatusLiteral
    submitted_at: datetime | None = None
    approved_at: datetime | None = None
    issued_at: datetime | None = None
    expires_at: datetime | None = None
    closed_at: datetime | None = None
    created_by: UUID | None = None
    total_assessed: float = 0.0
    total_paid: float = 0.0
    balance_due: float = 0.0
    unpaid_required_count: int = 0
    task_count: int = 0
    completed_task_count: int = 0
    created_at: datetime
    updated_at: datetime


class PermitListOut(BaseModel):
    items: list[PermitSummaryOut]
    total: int
    limit: int
    offset: int


class PermitDetailOut(PermitSummaryOut):
    balance: PermitBalanceOut
    people: list[PermitPersonOut] = Field(default_factory=list)
    tasks: list[PermitTaskOut] = Field(default_factory=list)
    fees: list[PermitFeeOut] = Field(default_factory=list)
    payments: list[PermitPaymentOut] = Field(default_factory=list)


class PermitCreate(BaseModel):
    permit_number: str | None = Field(None, max_length=40)
    permit_subtype_id: UUID
    asset_id: UUID | None = None
    title: str = Field(..., max_length=200)
    description: str | None = Field(None, max_length=2000)
    site_address: str | None = Field(None, max_length=300)
    mapbox_place_name: str | None = Field(None, max_length=400)
    mapbox_feature_id: str | None = Field(None, max_length=200)
    longitude: float | None = Field(None, ge=-180.0, le=180.0)
    latitude: float | None = Field(None, ge=-90.0, le=90.0)
    square_footage: float | None = Field(None, ge=0, le=100_000_000)
    valuation: float | None = Field(None, ge=0, le=1_000_000_000)
    status: Literal["draft", "submitted"] = "draft"

    @field_validator(
        "permit_number",
        "description",
        "site_address",
        "mapbox_place_name",
        "mapbox_feature_id",
    )
    @classmethod
    def clean_opt(cls, value: str | None) -> str | None:
        return _clean_optional_text(value)

    @field_validator("title")
    @classmethod
    def norm_title(cls, value: str) -> str:
        return _normalize_non_empty(value, "title")

    @model_validator(mode="after")
    def validate_coord_pair(self) -> "PermitCreate":
        if (self.longitude is None) != (self.latitude is None):
            raise ValueError("longitude and latitude must both be provided together")
        return self


class PermitUpdate(BaseModel):
    permit_subtype_id: UUID | None = None
    asset_id: UUID | None = None
    title: str | None = Field(None, max_length=200)
    description: str | None = Field(None, max_length=2000)
    site_address: str | None = Field(None, max_length=300)
    mapbox_place_name: str | None = Field(None, max_length=400)
    mapbox_feature_id: str | None = Field(None, max_length=200)
    longitude: float | None = Field(None, ge=-180.0, le=180.0)
    latitude: float | None = Field(None, ge=-90.0, le=90.0)
    square_footage: float | None = Field(None, ge=0, le=100_000_000)
    valuation: float | None = Field(None, ge=0, le=1_000_000_000)
    status: PermitStatusLiteral | None = None

    @field_validator(
        "description",
        "site_address",
        "mapbox_place_name",
        "mapbox_feature_id",
    )
    @classmethod
    def clean_opt(cls, value: str | None) -> str | None:
        return _clean_optional_text(value)

    @field_validator("title")
    @classmethod
    def norm_opt_title(cls, value: str | None) -> str | None:
        return None if value is None else _normalize_non_empty(value, "title")

    @model_validator(mode="after")
    def validate_coord_pair(self) -> "PermitUpdate":
        lon_set = "longitude" in self.model_fields_set
        lat_set = "latitude" in self.model_fields_set
        if lon_set != lat_set:
            raise ValueError("longitude and latitude must both be updated together")
        if (self.longitude is None) != (self.latitude is None):
            raise ValueError("longitude and latitude must both be null or numeric")
        return self


class PermitGeoJsonFeatureOut(BaseModel):
    type: Literal["Feature"] = "Feature"
    id: UUID
    geometry: dict[str, Any]
    properties: dict[str, Any]


class PermitGeoJsonCollectionOut(BaseModel):
    type: Literal["FeatureCollection"] = "FeatureCollection"
    features: list[PermitGeoJsonFeatureOut]
