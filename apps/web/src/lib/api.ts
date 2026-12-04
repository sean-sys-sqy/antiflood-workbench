import type {
  AdvisoryAudience,
  AdvisoryDraftResponse,
  AdvisorySeverity,
  AdvisorySourceRole,
  AISettings,
  AITestResult,
  AuditLogItem,
  CitizenReportItem,
  CityConfigResponse,
  EarthImpactResponse,
  EarthLayersResponse,
  GeeSyncResponse,
  HazardPOI,
  POIStatus,
  ResidentAdvisory,
  WeatherResponse,
} from "./types";

export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL?.replace(/\/$/, "") ||
  "http://localhost:8000";

const DEVICE_TOKEN_STORAGE_KEY = "antiflood_device_token";

export function getOrCreateDeviceToken(): string {
  if (typeof window === "undefined") return "";
  try {
    let token = window.localStorage.getItem(DEVICE_TOKEN_STORAGE_KEY);
    if (!token) {
      token =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `dev-${Math.random().toString(36).slice(2)}-${Date.now()}`;
      window.localStorage.setItem(DEVICE_TOKEN_STORAGE_KEY, token);
    }
    return token;
  } catch {
    return "browser-session-device";
  }
}

export function resolveAssetUrl(path: string | null): string | null {
  if (!path) return null;
  if (path.startsWith("http://") || path.startsWith("https://")) return path;
  return `${API_BASE_URL}${path.startsWith("/") ? path : `/${path}`}`;
}

export class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    cache: "no-store",
  });
  if (!res.ok) {
    const text = await res.text();
    let msg = text || `HTTP ${res.status}`;
    try {
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed.detail === "string") {
        msg = parsed.detail;
      }
    } catch {
      // Keep raw response text
    }
    throw new ApiError(res.status, msg);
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
  listPois: (view: "citizen" | "workbench", deviceToken?: string) => {
    const qs = deviceToken
      ? `?view=${view}&device_token=${encodeURIComponent(deviceToken)}`
      : `?view=${view}`;
    return apiFetch<HazardPOI[]>(`/api/pois${qs}`);
  },
  createPoi: (formData: FormData) =>
    apiFetch<HazardPOI>("/api/pois", {
      method: "POST",
      body: formData,
    }),
  corroboratePoi: (
    poiId: string,
    action: "confirm" | "receded",
    deviceToken?: string
  ) =>
    apiFetch<HazardPOI>(`/api/pois/${poiId}/corroborate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action,
        ...(deviceToken ? { device_token: deviceToken } : {}),
      }),
    }),
  reviewPoi: (
    poiId: string,
    payload: {
      status: POIStatus;
      actor_role: string;
      actor_name: string;
      assigned_unit?: string;
      note?: string;
      auto_broadcast?: boolean;
      expected_version?: number;
      actor_zone_id?: string;
    }
  ) =>
    apiFetch<HazardPOI>(`/api/pois/${poiId}/review`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  listPoiReports: (poiId: string) =>
    apiFetch<CitizenReportItem[]>(`/api/pois/${poiId}/reports`),
  retriagePoi: (poiId: string) =>
    apiFetch<HazardPOI>(`/api/pois/${poiId}/retriage`, {
      method: "POST",
    }),
  listAuditLogs: () => apiFetch<AuditLogItem[]>("/api/audit-logs?limit=60"),
  listAdvisories: () => apiFetch<ResidentAdvisory[]>("/api/advisories?limit=25"),
  draftAdvisory: (payload: {
    zone_id?: string | null;
    severity: AdvisorySeverity;
    source_role?: AdvisorySourceRole;
    audience?: AdvisoryAudience;
  }) =>
    apiFetch<AdvisoryDraftResponse>("/api/advisories/draft", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  createAdvisory: (payload: {
    zone_id?: string | null;
    poi_id?: string | null;
    severity: AdvisorySeverity;
    title?: string;
    message?: string;
    title_en?: string;
    title_zh?: string;
    message_en?: string;
    message_zh?: string;
    source_role?: AdvisorySourceRole;
    audience?: AdvisoryAudience;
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
    privacy_blur_enabled?: boolean;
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
  getEarthLayers: () => apiFetch<EarthLayersResponse>("/api/earth/layers"),
  getEarthImpact: (returnPeriod: number, rainMm: number) =>
    apiFetch<EarthImpactResponse>(
      `/api/earth/impact?return_period=${returnPeriod}&rain_mm=${rainMm}`
    ),
  importCommunities: (geojsonText: string) =>
    apiFetch<{ status: string; communities_count: number }>(
      "/api/earth/import-communities",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: geojsonText,
      }
    ),
  resetCommunities: () =>
    apiFetch<{ status: string; override_removed: boolean }>(
      "/api/earth/reset-communities",
      { method: "POST" }
    ),
  runGeeSync: () =>
    apiFetch<GeeSyncResponse>("/api/earth/gee-sync", { method: "POST" }),
  resetDemo: () =>
    apiFetch<{ status: string; seeded_count: number }>("/api/demo/reset", {
      method: "POST",
    }),
};
