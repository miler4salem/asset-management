import type {
  Domain,
  OperationsDashboard,
  PermitsDashboard,
  SavedSearch,
  SavedSearchInput,
  SavedSearchModule,
  UserLookupItem,
} from "../types/dashboard";
import { apiRequest } from "./client";

export async function fetchDomains(): Promise<Domain[]> {
  return apiRequest<Domain[]>("/api/domains", { timeoutMs: 20000 });
}

export async function fetchOperationsDashboard(): Promise<OperationsDashboard> {
  return apiRequest<OperationsDashboard>("/api/dashboard/operations", {
    timeoutMs: 25000,
  });
}

export async function fetchPermitsDashboard(): Promise<PermitsDashboard> {
  return apiRequest<PermitsDashboard>("/api/dashboard/permits", {
    timeoutMs: 25000,
  });
}

export async function fetchSavedSearches(
  module?: SavedSearchModule,
): Promise<SavedSearch[]> {
  const qs = module ? `?module=${module}` : "";
  return apiRequest<SavedSearch[]>(`/api/saved-searches${qs}`, {
    timeoutMs: 20000,
  });
}

export async function createSavedSearch(
  input: SavedSearchInput,
): Promise<SavedSearch> {
  return apiRequest<SavedSearch>("/api/saved-searches", {
    method: "POST",
    body: JSON.stringify(input),
    timeoutMs: 20000,
  });
}

export async function updateSavedSearch(
  id: string,
  input: Partial<SavedSearchInput>,
): Promise<SavedSearch> {
  return apiRequest<SavedSearch>(`/api/saved-searches/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input),
    timeoutMs: 20000,
  });
}

export async function deleteSavedSearch(id: string): Promise<void> {
  return apiRequest<void>(`/api/saved-searches/${id}`, {
    method: "DELETE",
    timeoutMs: 20000,
  });
}

export async function fetchUsersLookup(): Promise<UserLookupItem[]> {
  return apiRequest<UserLookupItem[]>("/api/users/lookup", {
    timeoutMs: 20000,
  });
}
