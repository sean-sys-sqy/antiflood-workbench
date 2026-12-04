import type {
  AdvisorySeverity,
  AISettings,
  AITestResult,
  AuditLogItem,
  CityConfigResponse,
  HazardPOI,
  POIStatus,
  ResidentAdvisory,
  WeatherResponse,
} from "./types";

export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL?.replace(/\/$/, "") ||
  "http://localhost:8000";

export function resolveAssetUrl(path: string | null): string | null {
  if (!path) return null;
  if (path.startsWith("http://") || path.startsWith("https://")) return path;
  return `${API_BASE_URL}${path.startsWith("/") ? path : `/${path}`}`;
}

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    cache: "no-store",
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(text || `HTTP ${res.status}`);
  }
  return res.json() as Promise<T>;
}

export const api = {
  getCityConfig: () => apiFetch<CityConfigResponse>("/api/config/city"),
  getWeather: (lat?: number, lng?: number) => {
    const qs =
      lat !== undefined && lng !== undefined
        ? `?lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(lng)}`
        : "";
    return apiFetch<WeatherResponse>(`/api/weather${qs}`);
  },
  listPois: (view: "citizen" | "workbench") =>
    apiFetch<HazardPOI[]>(`/api/pois?view=${view}`),
  createPoi: (formData: FormData) =>
    apiFetch<HazardPOI>("/api/pois", {
      method: "POST",
      body: formData,
    }),
  corroboratePoi: (poiId: string, action: "confirm" | "receded") =>
    apiFetch<HazardPOI>(`/api/pois/${poiId}/corroborate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    }),
  reviewPoi: (
    poiId: string,
    payload: {
      status: POIStatus;
      actor_role: string;
      actor_name: string;
      assigned_unit?: string;
      note?: string;
    }
  ) =>
    apiFetch<HazardPOI>(`/api/pois/${poiId}/review`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  retriagePoi: (poiId: string) =>
    apiFetch<HazardPOI>(`/api/pois/${poiId}/retriage`, {
      method: "POST",
    }),
  listAuditLogs: () => apiFetch<AuditLogItem[]>("/api/audit-logs?limit=60"),
  listAdvisories: () => apiFetch<ResidentAdvisory[]>("/api/advisories?limit=25"),
  createAdvisory: (payload: {
    zone_id?: string | null;
    poi_id?: string | null;
    severity: AdvisorySeverity;
    title: string;
    message: string;
    issued_by_unit: string;
  }) =>
    apiFetch<ResidentAdvisory>("/api/advisories", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  getAiSettings: () => apiFetch<AISettings>("/api/settings/ai"),
  updateAiSettings: (payload: {
    provider: string;
    base_url: string;
    model: string;
    api_key?: string;
    supports_vision: boolean;
  }) =>
    apiFetch<AISettings>("/api/settings/ai", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  testAiSettings: (payload: {
    provider: string;
    base_url: string;
    model: string;
    api_key?: string;
    supports_vision: boolean;
  }) =>
    apiFetch<AITestResult>("/api/settings/ai/test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  resetDemo: () =>
    apiFetch<{ status: string; seeded_count: number }>("/api/demo/reset", {
      method: "POST",
    }),
};
