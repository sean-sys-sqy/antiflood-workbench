export type POIStatus =
  | "pending_review"
  | "verified"
  | "responding"
  | "resolved"
  | "rejected";

export type RiskTierKey =
  | "very_high"
  | "high"
  | "medium"
  | "low"
  | "very_low";

export interface LocalizedName {
  en: string;
  zh: string;
}

export interface EmergencyHotline {
  label_en: string;
  label_zh: string;
  number: string;
}

export interface ReturnPeriodImpact {
  period_years: number;
  exposed_households: number;
  depth_scale: number;
}

export interface RiskStoryStep {
  step: number;
  zone_id: string;
  title_en: string;
  title_zh: string;
  narrative_en: string;
  narrative_zh: string;
}

export interface IbFProfile {
  station_name_en: string;
  station_name_zh: string;
  overall_risk_score: number;
  hazard_exposure: number;
  vulnerability: number;
  lack_of_coping_capacity: number;
  return_period_impacts: ReturnPeriodImpact[];
  risk_story_steps: RiskStoryStep[];
}

export interface CityProfileConfig {
  id: string;
  name: LocalizedName;
  country: string;
  timezone: string;
  map: {
    center: [number, number];
    zoom: number;
    bbox: [number, number, number, number];
    light_style_url?: string;
    dark_style_url?: string;
    basemap_tiles: string[];
    dark_basemap_tiles?: string[];
    dark_reference_tiles?: string[];
    default_theme?: "dark" | "light";
    attribution: string;
  };
  emergency_hotlines: EmergencyHotline[];
  rainfall_thresholds_mm_h: {
    watch: number;
    warning: number;
    emergency: number;
  };
  ai_default_provider: string;
  ibf_profile?: IbFProfile;
}

export interface CityConfigResponse {
  profile: CityProfileConfig;
  risk_zones: GeoJSON.FeatureCollection;
  available_profiles: string[];
  gee_enabled: boolean;
}

export interface DailyForecastItem {
  date: string;
  weekday_en: string;
  weekday_zh: string;
  day_num: number;
  month_en: string;
  precipitation_sum_mm: number;
  probability_max_pct: number | null;
  mode: "activate" | "readiness";
}

export interface WeatherResponse {
  source: string;
  offline_fallback: boolean;
  latitude: number;
  longitude: number;
  temperature_c: number | null;
  wind_speed_kmh: number | null;
  current_precipitation_mm: number;
  rain_mm: number;
  peak_next_12h_mm: number;
  alert_tier: "normal" | "watch" | "warning" | "emergency";
  thresholds_mm_h: {
    watch: number;
    warning: number;
    emergency: number;
  };
  hourly_next_12h: Array<{
    time: string;
    precipitation_mm: number;
    probability_pct: number | null;
  }>;
  daily_next_7d?: DailyForecastItem[];
}

export interface AIVerification {
  provider: string;
  model: string;
  used_vision: boolean;
  credibility_score: number;
  authenticity_status: string;
  estimated_depth_cm: number;
  risk_boost: number;
  weather_precipitation_mm: number;
  exif_present: boolean;
  duplicate_detected: boolean;
  duplicate_poi_id: string | null;
  forensics: Record<string, unknown>;
  summary_en: string;
  summary_zh: string;
  recommended_action_en: string;
  recommended_action_zh: string;
  fallback_reason: string | null;
  created_at: string;
}

export type ReportTrack = "standard_flood" | "sos_emergency";

export interface CitizenReportItem {
  id: string;
  poi_id: string;
  reporter_name: string;
  description: string;
  latitude: number;
  longitude: number;
  reported_depth_cm: number;
  photo_url: string | null;
  report_track: string;
  created_at: string;
}

export interface HazardPOI {
  id: string;
  city_id: string;
  title: string;
  title_zh?: string | null;
  description: string;
  description_zh?: string | null;
  latitude: number;
  longitude: number;
  reported_depth_cm: number;
  status: POIStatus;
  reporter_name: string;
  reporter_name_zh?: string | null;
  assigned_unit: string;
  assigned_unit_zh?: string | null;
  photo_url: string | null;
  confirm_count: number;
  receded_count: number;
  risk_zone_id: string | null;
  risk_zone_name_en: string | null;
  risk_zone_name_zh: string | null;
  risk_level: string;
  priority_score: number;
  is_demo_seed: boolean;
  created_at: string;
  updated_at: string;
  verification: AIVerification | null;
  user_vote?: "confirm" | "receded" | null;
  report_track?: string;
  report_count?: number;
  version?: number;
  sla_escalated?: boolean;
  sos_contact_masked?: string | null;
  clustered_into_existing?: boolean;
}

export interface AuditLogItem {
  id: string;
  poi_id: string | null;
  poi_title: string | null;
  poi_title_zh?: string | null;
  actor_role: string;
  actor_name: string;
  actor_name_zh?: string | null;
  action: string;
  from_status: string | null;
  to_status: string | null;
  note: string;
  note_zh?: string | null;
  created_at: string;
}

export interface AIProviderPreset {
  label: string;
  base_url: string;
  model: string;
  supports_vision: boolean;
  requires_api_key: boolean;
}

export interface AISettings {
  provider: string;
  base_url: string;
  model: string;
  supports_vision: boolean;
  api_key_configured: boolean;
  api_key_masked: string;
  privacy_blur_enabled?: boolean;
  presets: Record<string, AIProviderPreset>;
}

export interface AITestResult {
  ok: boolean;
  provider: string;
  model: string;
  message: string;
  latency_ms: number | null;
}

export type AdvisorySeverity = "detour" | "warning" | "evacuate";
export type AdvisorySourceRole =
  | "governance"
  | "rescue_unit"
  | "field_verifier"
  | "ai_auto";
export type AdvisoryAudience =
  | "all"
  | "citizens"
  | "field"
  | "citizens_and_field";

export interface ResidentAdvisory {
  id: string;
  city_id: string;
  zone_id: string | null;
  zone_name_en: string | null;
  zone_name_zh: string | null;
  poi_id: string | null;
  severity: AdvisorySeverity;
  title: string;
  title_en: string;
  title_zh: string;
  message: string;
  message_en: string;
  message_zh: string;
  source_role: AdvisorySourceRole;
  audience: AdvisoryAudience;
  issued_by_unit: string;
  issued_by_unit_zh?: string | null;
  created_at: string;
}

export interface AdvisoryDraftResponse {
  title_en: string;
  title_zh: string;
  message_en: string;
  message_zh: string;
  severity: AdvisorySeverity;
  provider: string;
  model: string;
  fallback_reason: string | null;
}

export type EarthRiskTier =
  | "very_high"
  | "high"
  | "medium"
  | "low"
  | "very_low";

export interface CommunityImpactItem {
  community_id: string;
  name_en: string;
  name_zh: string;
  district_en: string;
  district_zh: string;
  zone_id: string;
  households: number;
  population: number;
  elderly_ratio: number;
  elderly_population: number;
  basement_garages: number;
  exposed_households: number;
  exposed_population: number;
  exposed_elderly: number;
  exposed_garages: number;
  elevation_m: number;
  hand_m: number;
  twi_index: number;
  impervious_pct: number;
  active_poi_count: number;
  risk_score: number;
  risk_tier: EarthRiskTier;
  estimated_depth_cm: number;
  exposed: boolean;
}

export interface EarthLayersResponse {
  communities_count: number;
  pop_grid_cells: number;
  total_population: number;
  total_grid_population: number;
  data_source: "city_profile" | "municipal_override";
  communities_geojson: GeoJSON.FeatureCollection;
  population_grid_geojson: GeoJSON.FeatureCollection;
}

export interface EarthImpactResponse {
  return_period_years: number;
  rain_mm: number;
  data_source: "city_profile" | "municipal_override";
  totals: {
    total_communities: number;
    exposed_communities: number;
    exposed_households: number;
    exposed_population: number;
    vulnerable_elderly_pop: number;
    basement_garages_at_risk: number;
  };
  total_grid_population: number;
  by_return_period: Array<{
    period_years: number;
    exposed_communities: number;
    exposed_households: number;
    exposed_population: number;
  }>;
  communities: CommunityImpactItem[];
  communities_geojson: GeoJSON.FeatureCollection;
  population_grid_geojson: GeoJSON.FeatureCollection;
}

export interface GeeSyncResponse {
  mode: string;
  gee_enabled: boolean;
  note: string;
  datasets: string[];
  communities_count: number;
  pop_grid_cells: number;
  total_population: number;
  synced_at: string;
}
