import { DEFAULT_VIEWPORT, MAPBOX_ACCESS_TOKEN } from "../config/map";
import type {
  AuditLogListParams,
  AuditLogListResponse,
  FeeSchedule,
  FeeScheduleInput,
  HolderRole,
  License,
  LicenseInput,
  LicenseStatus,
  MapboxGeocodeCandidate,
  PartyType,
  PaymentMethod,
  PermitCreateInput,
  PermitDetail,
  PermitFeeStatus,
  PermitGeoJsonCollection,
  PermitListParams,
  PermitPartyRole,
  PermitStatus,
  PermitSubtype,
  PermitSubtypeInput,
  PermitSummary,
  PermitTaskStatus,
  PermitType,
  PermitTypeInput,
  PermitUpdateInput,
  Person,
  PersonInput,
  PersonLicense,
  PersonLicenseInput,
  WorkflowTaskTemplate,
  WorkflowTaskTemplateInput,
} from "../types/permitting";
import { apiRequest } from "./client";

// ---------------------------------------------------------------------------
// Direct Mapbox Geocoding API v6 (no Mapbox SDK wrapper)
// ---------------------------------------------------------------------------

export async function geocodeAddressMapbox(
  query: string,
  signal?: AbortSignal,
): Promise<MapboxGeocodeCandidate[]> {
  const trimmed = query.trim();
  if (!trimmed || !MAPBOX_ACCESS_TOKEN) {
    return [];
  }

  const params = new URLSearchParams({
    q: trimmed,
    access_token: MAPBOX_ACCESS_TOKEN,
    autocomplete: "true",
    limit: "5",
    country: "US",
    proximity: `${DEFAULT_VIEWPORT.longitude},${DEFAULT_VIEWPORT.latitude}`,
  });

  const response = await fetch(
    `https://api.mapbox.com/search/geocode/v6/forward?${params.toString()}`,
    {
      method: "GET",
      signal,
      headers: { Accept: "application/json" },
    },
  );

  if (!response.ok) {
    throw new Error(`Mapbox geocoding failed (HTTP ${response.status})`);
  }

  const data = (await response.json()) as {
    features?: Array<{
      id?: string;
      geometry?: { type?: string; coordinates?: unknown };
      properties?: {
        full_address?: string;
        place_formatted?: string;
        name?: string;
        name_preferred?: string;
      };
    }>;
  };

  const candidates: MapboxGeocodeCandidate[] = [];
  for (const feature of data.features ?? []) {
    const coords = feature.geometry?.coordinates;
    if (
      feature.geometry?.type !== "Point" ||
      !Array.isArray(coords) ||
      coords.length < 2 ||
      typeof coords[0] !== "number" ||
      typeof coords[1] !== "number"
    ) {
      continue;
    }

    const props = feature.properties ?? {};
    const shortName = props.name_preferred || props.name || "";
    const placeName =
      props.full_address ||
      [shortName, props.place_formatted].filter(Boolean).join(", ") ||
      "Selected location";

    candidates.push({
      id: String(feature.id ?? `${coords[0]},${coords[1]}`),
      place_name: placeName,
      short_address: shortName || placeName,
      longitude: coords[0],
      latitude: coords[1],
    });
  }

  return candidates;
}

// ---------------------------------------------------------------------------
// Unified Audit Logs
// ---------------------------------------------------------------------------

export async function fetchAuditLogs(
  filters: AuditLogListParams = {},
): Promise<AuditLogListResponse> {
  const params = new URLSearchParams();
  if (filters.schema_name) params.set("schema_name", filters.schema_name);
  if (filters.table_name) params.set("table_name", filters.table_name);
  if (filters.record_id) params.set("record_id", filters.record_id);
  if (filters.action) params.set("action", filters.action);
  if (filters.current_domain_only) params.set("current_domain_only", "true");
  if (filters.search?.trim()) params.set("search", filters.search.trim());
  if (filters.limit !== undefined) params.set("limit", String(filters.limit));
  if (filters.offset !== undefined) params.set("offset", String(filters.offset));
  const qs = params.toString();
  return apiRequest<AuditLogListResponse>(
    `/api/audit-logs${qs ? `?${qs}` : ""}`,
  );
}

// ---------------------------------------------------------------------------
// Permitting Configuration (Types, Subtypes, Task Templates, Fee Schedules)
// ---------------------------------------------------------------------------

export async function fetchPermitTypes(
  activeOnly = false,
): Promise<PermitType[]> {
  return apiRequest<PermitType[]>(
    `/api/permitting/types${activeOnly ? "?active_only=true" : ""}`,
  );
}

export async function createPermitType(
  input: PermitTypeInput,
): Promise<PermitType> {
  return apiRequest<PermitType>("/api/permitting/types", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function updatePermitType(
  id: string,
  input: Partial<PermitTypeInput>,
): Promise<PermitType> {
  return apiRequest<PermitType>(`/api/permitting/types/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export async function deletePermitType(id: string): Promise<void> {
  await apiRequest<void>(`/api/permitting/types/${id}`, {
    method: "DELETE",
  });
}

export async function fetchPermitSubtypes(
  options: { permitTypeId?: string; activeOnly?: boolean } = {},
): Promise<PermitSubtype[]> {
  const params = new URLSearchParams();
  if (options.permitTypeId) params.set("permit_type_id", options.permitTypeId);
  if (options.activeOnly) params.set("active_only", "true");
  const qs = params.toString();
  return apiRequest<PermitSubtype[]>(
    `/api/permitting/subtypes${qs ? `?${qs}` : ""}`,
  );
}

export async function createPermitSubtype(
  input: PermitSubtypeInput,
): Promise<PermitSubtype> {
  return apiRequest<PermitSubtype>("/api/permitting/subtypes", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function updatePermitSubtype(
  id: string,
  input: Partial<PermitSubtypeInput>,
): Promise<PermitSubtype> {
  return apiRequest<PermitSubtype>(`/api/permitting/subtypes/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export async function deletePermitSubtype(id: string): Promise<void> {
  await apiRequest<void>(`/api/permitting/subtypes/${id}`, {
    method: "DELETE",
  });
}

export async function fetchTaskTemplates(
  subtypeId: string,
): Promise<WorkflowTaskTemplate[]> {
  return apiRequest<WorkflowTaskTemplate[]>(
    `/api/permitting/subtypes/${subtypeId}/task-templates`,
  );
}

export async function createTaskTemplate(
  subtypeId: string,
  input: WorkflowTaskTemplateInput,
): Promise<WorkflowTaskTemplate> {
  return apiRequest<WorkflowTaskTemplate>(
    `/api/permitting/subtypes/${subtypeId}/task-templates`,
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
}

export async function updateTaskTemplate(
  templateId: string,
  input: Partial<WorkflowTaskTemplateInput>,
): Promise<WorkflowTaskTemplate> {
  return apiRequest<WorkflowTaskTemplate>(
    `/api/permitting/task-templates/${templateId}`,
    {
      method: "PATCH",
      body: JSON.stringify(input),
    },
  );
}

export async function deleteTaskTemplate(templateId: string): Promise<void> {
  await apiRequest<void>(`/api/permitting/task-templates/${templateId}`, {
    method: "DELETE",
  });
}

export async function fetchFeeSchedules(
  subtypeId: string,
): Promise<FeeSchedule[]> {
  return apiRequest<FeeSchedule[]>(
    `/api/permitting/subtypes/${subtypeId}/fee-schedules`,
  );
}

export async function createFeeSchedule(
  subtypeId: string,
  input: FeeScheduleInput,
): Promise<FeeSchedule> {
  return apiRequest<FeeSchedule>(
    `/api/permitting/subtypes/${subtypeId}/fee-schedules`,
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
}

export async function updateFeeSchedule(
  scheduleId: string,
  input: Partial<FeeScheduleInput>,
): Promise<FeeSchedule> {
  return apiRequest<FeeSchedule>(
    `/api/permitting/fee-schedules/${scheduleId}`,
    {
      method: "PATCH",
      body: JSON.stringify(input),
    },
  );
}

export async function deleteFeeSchedule(scheduleId: string): Promise<void> {
  await apiRequest<void>(`/api/permitting/fee-schedules/${scheduleId}`, {
    method: "DELETE",
  });
}

// ---------------------------------------------------------------------------
// Parties & Licenses
// ---------------------------------------------------------------------------

export async function fetchPeople(
  options: { partyType?: PartyType; search?: string } = {},
): Promise<Person[]> {
  const params = new URLSearchParams();
  if (options.partyType) params.set("party_type", options.partyType);
  if (options.search?.trim()) params.set("search", options.search.trim());
  const qs = params.toString();
  return apiRequest<Person[]>(`/api/permitting/people${qs ? `?${qs}` : ""}`);
}

export async function createPerson(input: PersonInput): Promise<Person> {
  return apiRequest<Person>("/api/permitting/people", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function updatePerson(
  id: string,
  input: Partial<PersonInput>,
): Promise<Person> {
  return apiRequest<Person>(`/api/permitting/people/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export async function deletePerson(id: string): Promise<void> {
  await apiRequest<void>(`/api/permitting/people/${id}`, {
    method: "DELETE",
  });
}

export async function fetchLicenses(
  options: { status?: LicenseStatus; search?: string } = {},
): Promise<License[]> {
  const params = new URLSearchParams();
  if (options.status) params.set("status", options.status);
  if (options.search?.trim()) params.set("search", options.search.trim());
  const qs = params.toString();
  return apiRequest<License[]>(
    `/api/permitting/licenses${qs ? `?${qs}` : ""}`,
  );
}

export async function createLicense(input: LicenseInput): Promise<License> {
  return apiRequest<License>("/api/permitting/licenses", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function updateLicense(
  id: string,
  input: Partial<LicenseInput>,
): Promise<License> {
  return apiRequest<License>(`/api/permitting/licenses/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export async function deleteLicense(id: string): Promise<void> {
  await apiRequest<void>(`/api/permitting/licenses/${id}`, {
    method: "DELETE",
  });
}

export async function fetchPersonLicenses(
  options: { personId?: string; licenseId?: string } = {},
): Promise<PersonLicense[]> {
  const params = new URLSearchParams();
  if (options.personId) params.set("person_id", options.personId);
  if (options.licenseId) params.set("license_id", options.licenseId);
  const qs = params.toString();
  return apiRequest<PersonLicense[]>(
    `/api/permitting/person-licenses${qs ? `?${qs}` : ""}`,
  );
}

export async function createPersonLicense(
  input: PersonLicenseInput,
): Promise<PersonLicense> {
  return apiRequest<PersonLicense>("/api/permitting/person-licenses", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function updatePersonLicense(
  id: string,
  input: {
    holder_role?: HolderRole;
    effective_date?: string;
    end_date?: string | null;
  },
): Promise<PersonLicense> {
  return apiRequest<PersonLicense>(`/api/permitting/person-licenses/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export async function deletePersonLicense(id: string): Promise<void> {
  await apiRequest<void>(`/api/permitting/person-licenses/${id}`, {
    method: "DELETE",
  });
}

// ---------------------------------------------------------------------------
// Permits, Parties, Tasks, Fees & Payments
// ---------------------------------------------------------------------------

export async function fetchPermitsGeoJson(
  options: { status?: PermitStatus; permitSubtypeId?: string; search?: string } = {},
): Promise<PermitGeoJsonCollection> {
  const params = new URLSearchParams();
  if (options.status) params.set("status", options.status);
  if (options.permitSubtypeId) params.set("permit_subtype_id", options.permitSubtypeId);
  if (options.search?.trim()) params.set("search", options.search.trim());
  const qs = params.toString();
  return apiRequest<PermitGeoJsonCollection>(
    `/api/permits/geojson${qs ? `?${qs}` : ""}`,
  );
}

export async function fetchPermitsList(
  filters: PermitListParams = {},
): Promise<{ items: PermitSummary[]; total: number; limit: number; offset: number }> {
  const params = new URLSearchParams();
  if (filters.saved_search_id) {
    params.set("saved_search_id", filters.saved_search_id);
  }
  if (filters.status) params.set("status", filters.status);
  if (filters.statuses) params.set("statuses", filters.statuses);
  if (filters.permit_subtype_id) params.set("permit_subtype_id", filters.permit_subtype_id);
  if (filters.asset_id) params.set("asset_id", filters.asset_id);
  if (filters.unpaid_required !== undefined) {
    params.set("unpaid_required", String(filters.unpaid_required));
  }
  if (filters.search?.trim()) params.set("search", filters.search.trim());
  if (filters.limit !== undefined) params.set("limit", String(filters.limit));
  if (filters.offset !== undefined) params.set("offset", String(filters.offset));
  const qs = params.toString();
  return apiRequest(`/api/permits${qs ? `?${qs}` : ""}`);
}

export async function fetchPermitDetail(permitId: string): Promise<PermitDetail> {
  return apiRequest<PermitDetail>(`/api/permits/${permitId}`);
}

export async function createPermit(input: PermitCreateInput): Promise<PermitDetail> {
  return apiRequest<PermitDetail>("/api/permits", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function updatePermit(
  permitId: string,
  input: PermitUpdateInput,
): Promise<PermitDetail> {
  return apiRequest<PermitDetail>(`/api/permits/${permitId}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export async function deletePermit(permitId: string): Promise<void> {
  await apiRequest<void>(`/api/permits/${permitId}`, {
    method: "DELETE",
  });
}

export async function addPermitPerson(
  permitId: string,
  input: {
    person_id: string;
    party_role: PermitPartyRole;
    person_license_id?: string | null;
  },
): Promise<PermitDetail> {
  return apiRequest<PermitDetail>(`/api/permits/${permitId}/people`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function removePermitPerson(
  permitId: string,
  linkId: string,
): Promise<PermitDetail> {
  return apiRequest<PermitDetail>(`/api/permits/${permitId}/people/${linkId}`, {
    method: "DELETE",
  });
}

export async function updatePermitTask(
  permitId: string,
  taskId: string,
  input: {
    status?: PermitTaskStatus;
    assigned_user_id?: string | null;
    due_date?: string | null;
    review_notes?: string | null;
  },
): Promise<PermitDetail> {
  return apiRequest<PermitDetail>(`/api/permits/${permitId}/tasks/${taskId}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export async function addPermitFee(
  permitId: string,
  input: {
    fee_code?: string | null;
    description: string;
    amount_assessed: number;
    is_required: boolean;
  },
): Promise<PermitDetail> {
  return apiRequest<PermitDetail>(`/api/permits/${permitId}/fees`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function updatePermitFee(
  permitId: string,
  feeId: string,
  input: {
    status?: PermitFeeStatus;
    description?: string;
    amount_assessed?: number;
    is_required?: boolean;
  },
): Promise<PermitDetail> {
  return apiRequest<PermitDetail>(`/api/permits/${permitId}/fees/${feeId}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export async function recordPermitPayment(
  permitId: string,
  input: {
    amount_paid: number;
    payment_method: PaymentMethod;
    reference_number?: string | null;
    notes?: string | null;
  },
): Promise<PermitDetail> {
  return apiRequest<PermitDetail>(`/api/permits/${permitId}/payments`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function deletePermitPayment(
  permitId: string,
  paymentId: string,
): Promise<PermitDetail> {
  return apiRequest<PermitDetail>(
    `/api/permits/${permitId}/payments/${paymentId}`,
    {
      method: "DELETE",
    },
  );
}
