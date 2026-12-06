export type AuditAction = "INSERT" | "UPDATE" | "DELETE";

export interface AuditLogEntry {
  id: number;
  schema_name: string;
  table_name: string;
  record_id: string | null;
  action: AuditAction;
  changed_by: string | null;
  changed_by_name: string | null;
  changed_by_email: string | null;
  domain_id: string | null;
  changed_at: string;
  old_data: Record<string, unknown> | null;
  new_data: Record<string, unknown> | null;
}

export interface AuditLogListResponse {
  items: AuditLogEntry[];
  total: number;
  limit: number;
  offset: number;
}

export interface AuditLogListParams {
  schema_name?: string;
  table_name?: string;
  record_id?: string;
  action?: AuditAction;
  current_domain_only?: boolean;
  search?: string;
  limit?: number;
  offset?: number;
}

export type FeeCalculationType = "flat" | "per_sqft" | "percentage";
export type PartyType = "individual" | "organization";
export type LicenseStatus = "active" | "expired" | "suspended";
export type HolderRole = "primary_holder" | "qualifier" | "authorized_agent";
export type PermitPartyRole =
  | "applicant"
  | "owner"
  | "contractor"
  | "design_professional";

export type PermitStatus =
  | "draft"
  | "submitted"
  | "in_review"
  | "approved"
  | "issued"
  | "expired"
  | "closed"
  | "cancelled";

export type PermitTaskStatus =
  | "pending"
  | "in_progress"
  | "approved"
  | "revisions_required"
  | "waived";

export type PermitFeeStatus = "unpaid" | "paid" | "waived";

export type PaymentMethod =
  | "cash"
  | "check"
  | "card"
  | "ach"
  | "online"
  | "other";

export interface PermitType {
  id: string;
  code: string;
  name: string;
  description: string | null;
  is_active: boolean;
  subtype_count: number;
  created_at: string;
  updated_at: string;
}

export interface PermitTypeInput {
  code: string;
  name: string;
  description: string | null;
  is_active: boolean;
}

export interface PermitSubtype {
  id: string;
  permit_type_id: string;
  permit_type_code: string;
  permit_type_name: string;
  code: string;
  name: string;
  prefix: string;
  description: string | null;
  default_expiration_days: number;
  requires_licensed_contractor: boolean;
  requires_design_professional: boolean;
  is_active: boolean;
  task_template_count: number;
  fee_schedule_count: number;
  permit_count: number;
  created_at: string;
  updated_at: string;
}

export interface PermitSubtypeInput {
  permit_type_id: string;
  code: string;
  name: string;
  prefix: string;
  description: string | null;
  default_expiration_days: number;
  requires_licensed_contractor: boolean;
  requires_design_professional: boolean;
  is_active: boolean;
}

export interface WorkflowTaskTemplate {
  id: string;
  permit_subtype_id: string;
  step_order: number;
  task_name: string;
  assigned_role_code: string | null;
  is_blocking: boolean;
  default_due_days: number | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface WorkflowTaskTemplateInput {
  step_order: number;
  task_name: string;
  assigned_role_code: string | null;
  is_blocking: boolean;
  default_due_days: number | null;
  is_active: boolean;
}

export interface FeeSchedule {
  id: string;
  permit_subtype_id: string;
  fee_code: string;
  description: string;
  calculation_type: FeeCalculationType;
  base_amount: number;
  is_required: boolean;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface FeeScheduleInput {
  fee_code: string;
  description: string;
  calculation_type: FeeCalculationType;
  base_amount: number;
  is_required: boolean;
  is_active: boolean;
}

export interface Person {
  id: string;
  party_type: PartyType;
  full_name: string | null;
  organization_name: string | null;
  display_name: string;
  email: string | null;
  phone: string | null;
  mailing_address: string | null;
  license_count: number;
  created_at: string;
  updated_at: string;
}

export interface PersonInput {
  party_type: PartyType;
  full_name: string | null;
  organization_name: string | null;
  email: string | null;
  phone: string | null;
  mailing_address: string | null;
}

export interface License {
  id: string;
  license_number: string;
  license_type: string;
  issuing_authority: string | null;
  issued_date: string | null;
  expiration_date: string;
  status: LicenseStatus;
  is_currently_valid: boolean;
  holder_count: number;
  created_at: string;
  updated_at: string;
}

export interface LicenseInput {
  license_number: string;
  license_type: string;
  issuing_authority: string | null;
  issued_date: string | null;
  expiration_date: string;
  status: LicenseStatus;
}

export interface PersonLicense {
  id: string;
  person_id: string;
  person_display_name: string;
  party_type: PartyType;
  license_id: string;
  license_number: string;
  license_type: string;
  license_status: LicenseStatus;
  expiration_date: string;
  is_currently_valid: boolean;
  holder_role: HolderRole;
  effective_date: string;
  end_date: string | null;
  created_at: string;
  updated_at: string;
}

export interface PersonLicenseInput {
  person_id: string;
  license_id: string;
  holder_role: HolderRole;
  effective_date?: string | null;
  end_date?: string | null;
}

export interface PermitBalance {
  permit_id: string;
  total_assessed: number;
  total_waived: number;
  required_assessed: number;
  total_paid: number;
  balance_due: number;
  unpaid_required_count: number;
}

export interface PermitPerson {
  id: string;
  permit_id: string;
  person_id: string;
  party_type: PartyType;
  display_name: string;
  email: string | null;
  phone: string | null;
  party_role: PermitPartyRole;
  person_license_id: string | null;
  license_number: string | null;
  license_type: string | null;
  license_status: LicenseStatus | null;
  license_expiration_date: string | null;
  holder_role: HolderRole | null;
  license_currently_valid: boolean | null;
  created_at: string;
}

export interface PermitTask {
  id: string;
  permit_id: string;
  template_id: string | null;
  step_order: number;
  task_name: string;
  assigned_role_code: string | null;
  assigned_user_id: string | null;
  assigned_user_name: string | null;
  is_blocking: boolean;
  status: PermitTaskStatus;
  due_date: string | null;
  completed_at: string | null;
  review_notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface PermitFee {
  id: string;
  permit_id: string;
  fee_schedule_id: string | null;
  fee_code: string | null;
  description: string;
  amount_assessed: number;
  is_required: boolean;
  status: PermitFeeStatus;
  created_at: string;
  updated_at: string;
}

export interface PermitPayment {
  id: string;
  permit_id: string;
  amount_paid: number;
  payment_method: PaymentMethod;
  reference_number: string | null;
  paid_at: string;
  received_by: string | null;
  received_by_name: string | null;
  notes: string | null;
  created_at: string;
}

export interface PermitSummary {
  id: string;
  permit_number: string;
  permit_subtype_id: string;
  permit_subtype_code: string;
  permit_subtype_name: string;
  permit_type_id: string;
  permit_type_code: string;
  permit_type_name: string;
  requires_licensed_contractor: boolean;
  requires_design_professional: boolean;
  asset_id: string | null;
  asset_tag: string | null;
  asset_name: string | null;
  title: string;
  description: string | null;
  site_address: string | null;
  mapbox_place_name: string | null;
  mapbox_feature_id: string | null;
  longitude: number | null;
  latitude: number | null;
  square_footage: number | null;
  valuation: number | null;
  status: PermitStatus;
  submitted_at: string | null;
  approved_at: string | null;
  issued_at: string | null;
  expires_at: string | null;
  closed_at: string | null;
  created_by: string | null;
  total_assessed: number;
  total_paid: number;
  balance_due: number;
  unpaid_required_count: number;
  task_count: number;
  completed_task_count: number;
  created_at: string;
  updated_at: string;
}

export interface PermitDetail extends PermitSummary {
  balance: PermitBalance;
  people: PermitPerson[];
  tasks: PermitTask[];
  fees: PermitFee[];
  payments: PermitPayment[];
}

export interface PermitListParams {
  saved_search_id?: string;
  status?: PermitStatus;
  statuses?: string;
  permit_subtype_id?: string;
  asset_id?: string;
  unpaid_required?: boolean;
  search?: string;
  limit?: number;
  offset?: number;
}

export interface PermitCreateInput {
  permit_number?: string | null;
  permit_subtype_id: string;
  asset_id?: string | null;
  title: string;
  description?: string | null;
  site_address?: string | null;
  mapbox_place_name?: string | null;
  mapbox_feature_id?: string | null;
  longitude?: number | null;
  latitude?: number | null;
  square_footage?: number | null;
  valuation?: number | null;
  status?: "draft" | "submitted";
}

export interface PermitUpdateInput {
  permit_subtype_id?: string;
  asset_id?: string | null;
  title?: string;
  description?: string | null;
  site_address?: string | null;
  mapbox_place_name?: string | null;
  mapbox_feature_id?: string | null;
  longitude?: number | null;
  latitude?: number | null;
  square_footage?: number | null;
  valuation?: number | null;
  status?: PermitStatus;
}

export interface PermitGeoJsonFeature {
  type: "Feature";
  id: string;
  geometry: {
    type: "Point";
    coordinates: [number, number];
  };
  properties: {
    id: string;
    permit_number: string;
    title: string;
    status: PermitStatus;
    site_address: string | null;
    longitude: number;
    latitude: number;
    permit_subtype_name: string;
    permit_type_name: string;
  };
}

export interface PermitGeoJsonCollection {
  type: "FeatureCollection";
  features: PermitGeoJsonFeature[];
}

export interface MapboxGeocodeCandidate {
  id: string;
  place_name: string;
  short_address: string;
  longitude: number;
  latitude: number;
}
