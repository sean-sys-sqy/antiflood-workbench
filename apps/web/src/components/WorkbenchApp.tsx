"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Bot,
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CloudRain,
  Droplets,
  Globe,
  History,
  Layers,
  List,
  LogOut,
  MapPin,
  Moon,
  PhoneCall,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Sparkles,
  Sun,
  ThumbsUp,
  Truck,
  X,
  XCircle,
} from "lucide-react";
import { useI18n } from "@/i18n/context";
import { api, resolveAssetUrl } from "@/lib/api";
import type {
  AISettings,
  AITestResult,
  AuditLogItem,
  CityConfigResponse,
  DailyForecastItem,
  HazardPOI,
  POIStatus,
  RiskTierKey,
  WeatherResponse,
} from "@/lib/types";
import { CitizenReportModal } from "./CitizenReportModal";
import { FloodMap } from "./FloodMap";
import { RoleGate, type UserTier } from "./RoleGate";

type ModuleKey = "incidents" | "ibf" | "visrisk" | "settings";
type IbFTabKey = "existing" | "exposed" | "impacted";
type WorkbenchRole = "field_verifier" | "rescue_unit" | "command_admin";

const STATUS_DOT: Record<POIStatus, string> = {
  pending_review: "#e5a93c",
  verified: "#dc2626",
  responding: "#0369a1",
  resolved: "#15803d",
  rejected: "#64748b",
};

const LIGHT_STATUS_BADGE: Record<POIStatus, string> = {
  pending_review: "bg-amber-50 text-amber-900 border-amber-300",
  verified: "bg-rose-50 text-rose-900 border-rose-300",
  responding: "bg-sky-50 text-sky-900 border-sky-300",
  resolved: "bg-emerald-50 text-emerald-900 border-emerald-300",
  rejected: "bg-slate-100 text-slate-700 border-slate-300",
};

const RISK_TIER_META: Array<{
  key: RiskTierKey;
  color: string;
  textClass: string;
  range: string;
}> = [
  { key: "very_high", color: "#b91c1c", textClass: "text-white", range: "6.5–10" },
  { key: "high", color: "#c2411c", textClass: "text-white", range: "5.0–6.4" },
  { key: "medium", color: "#e5a93c", textClass: "text-slate-950", range: "3.5–4.9" },
  { key: "low", color: "#7fb65a", textClass: "text-slate-950", range: "2.0–3.4" },
  { key: "very_low", color: "#2563eb", textClass: "text-white", range: "0–1.9" },
];

export function WorkbenchApp() {
  const { lang, setLang, t } = useI18n();

  const [activeTier, setActiveTier] = useState<UserTier | null>(null);
  const [activeModule, setActiveModule] = useState<ModuleKey>("incidents");

  const [cityConfig, setCityConfig] = useState<CityConfigResponse | null>(null);
  const [weather, setWeather] = useState<WeatherResponse | null>(null);
  const [pois, setPois] = useState<HazardPOI[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [aiSettings, setAiSettings] = useState<AISettings | null>(null);

  const [selectedPoiId, setSelectedPoiId] = useState<string | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [basemapTheme, setBasemapTheme] = useState<"dark" | "light">("light");
  const [showRiskZones, setShowRiskZones] = useState(true);
  const [riskOpacity, setRiskOpacity] = useState(0.75);
  const [focusZoneId, setFocusZoneId] = useState<string | null>(null);
  const [resetViewSignal, setResetViewSignal] = useState(0);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Citizen state
  const [citizenListOpen, setCitizenListOpen] = useState(false);
  const [hotlinesOpen, setHotlinesOpen] = useState(false);

  // IbF state
  const [ibfTab, setIbfTab] = useState<IbFTabKey>("existing");
  const [selectedTierFilter, setSelectedTierFilter] = useState<RiskTierKey | null>(null);
  const [selectedForecastIndex, setSelectedForecastIndex] = useState(0);

  // Incidents / Governance Workbench state
  const [incidentScope, setIncidentScope] = useState<"all" | "public">("all");
  const [role, setRole] = useState<WorkbenchRole>("command_admin");
  const [incidentsSubtab, setIncidentsSubtab] = useState<"queue" | "audit">("queue");
  const [assignedUnitInput, setAssignedUnitInput] = useState("");
  const [moderatorNoteInput, setModeratorNoteInput] = useState("");
  const [retriaging, setRetriaging] = useState(false);

  // VisRisk state
  const [returnPeriodYears, setReturnPeriodYears] = useState<number>(20);
  const [storyStepIndex, setStoryStepIndex] = useState(0);

  // Citizen reporting modal & map-pick state
  const [reportOpen, setReportOpen] = useState(false);
  const [pickingMode, setPickingMode] = useState(false);
  const [pickedCoords, setPickedCoords] = useState<{ lat: number; lng: number } | null>(null);

  // Settings form state
  const [aiForm, setAiForm] = useState({
    provider: "deepseek",
    base_url: "https://api.deepseek.com/v1",
    model: "deepseek-chat",
    api_key: "",
    supports_vision: false,
  });
  const [savingAi, setSavingAi] = useState(false);
  const [testingAi, setTestingAi] = useState(false);
  const [aiTestResult, setAiTestResult] = useState<AITestResult | null>(null);
  const [resettingDemo, setResettingDemo] = useState(false);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 4000);
  }, []);

  const loadAll = useCallback(async () => {
    try {
      setLoadError(null);
      const [cfg, allPois, logs, aiCfg] = await Promise.all([
        api.getCityConfig(),
        api.listPois("workbench"),
        api.listAuditLogs(),
        api.getAiSettings(),
      ]);
      setCityConfig(cfg);
      setPois(allPois);
      setAuditLogs(logs);
      setAiSettings(aiCfg);
      setAiForm({
        provider: aiCfg.provider,
        base_url: aiCfg.base_url,
        model: aiCfg.model,
        api_key: "",
        supports_vision: aiCfg.supports_vision,
      });
      setPickedCoords((prev) =>
        prev || {
          lat: cfg.profile.map.center[1],
          lng: cfg.profile.map.center[0],
        }
      );
      setSelectedPoiId((prev) => {
        if (prev && allPois.some((p) => p.id === prev)) return prev;
        return allPois[0]?.id ?? null;
      });
      setLoading(false);

      api
        .getWeather()
        .then((wx) => setWeather(wx))
        .catch(() => {});
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : "Failed to connect to backend API."
      );
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleSelectTier = useCallback((tier: UserTier) => {
    setActiveTier(tier);
    setActiveModule("incidents");
    setBasemapTheme("light");
    setFocusZoneId(null);
    setDetailOpen(false);
    setCitizenListOpen(false);
    setHotlinesOpen(false);
    if (tier === "field") {
      setRole("field_verifier");
      setIncidentScope("all");
    } else if (tier === "governance") {
      setRole("command_admin");
      setIncidentScope("all");
    }
  }, []);

  const handleSwitchModule = useCallback((mod: ModuleKey) => {
    setActiveModule(mod);
    if (mod === "ibf" || mod === "visrisk") {
      setBasemapTheme("dark");
      setDetailOpen(false);
    } else if (mod === "incidents") {
      setBasemapTheme("light");
      setFocusZoneId(null);
    }
  }, []);

  const publicPois = useMemo(
    () =>
      pois.filter((p) =>
        ["verified", "responding", "resolved"].includes(p.status)
      ),
    [pois]
  );

  const visiblePois = useMemo(() => {
    if (activeTier === "citizen") {
      return publicPois;
    }
    if (activeModule === "incidents") {
      return incidentScope === "public" ? publicPois : pois;
    }
    if (selectedTierFilter && cityConfig) {
      const matchingZones = new Set(
        cityConfig.risk_zones.features
          .filter(
            (f) =>
              (f.properties?.risk_tier || f.properties?.risk_level) ===
              selectedTierFilter
          )
          .map((f) => String(f.properties?.zone_id))
      );
      return publicPois.filter(
        (p) => p.risk_zone_id && matchingZones.has(p.risk_zone_id)
      );
    }
    return publicPois;
  }, [activeTier, activeModule, incidentScope, publicPois, pois, selectedTierFilter, cityConfig]);

  const selectedPoi = useMemo(() => {
    const found = visiblePois.find((p) => p.id === selectedPoiId);
    return found ?? visiblePois[0] ?? null;
  }, [visiblePois, selectedPoiId]);

  const handleSelectPoi = useCallback((poi: HazardPOI) => {
    setSelectedPoiId(poi.id);
    setAssignedUnitInput(poi.assigned_unit || "");
    setDetailOpen(true);
    setCitizenListOpen(false);
  }, []);

  const tierExposureCounts = useMemo(() => {
    const counts: Record<RiskTierKey, number> = {
      very_high: 0,
      high: 0,
      medium: 0,
      low: 0,
      very_low: 0,
    };
    if (!cityConfig) return counts;
    for (const feat of cityConfig.risk_zones.features) {
      const tier = (feat.properties?.risk_tier ||
        feat.properties?.risk_level ||
        "medium") as RiskTierKey;
      const households = Number(feat.properties?.exposed_households || 0);
      if (tier in counts) {
        counts[tier] += households;
      }
    }
    return counts;
  }, [cityConfig]);

  const incidentKpis = useMemo(
    () => ({
      total: pois.length,
      pending: pois.filter((p) => p.status === "pending_review").length,
      verified: pois.filter((p) => p.status === "verified").length,
      responding: pois.filter((p) => p.status === "responding").length,
      resolved: pois.filter((p) => p.status === "resolved").length,
    }),
    [pois]
  );

  const activeReturnPeriodScale = useMemo(() => {
    const list = cityConfig?.profile.ibf_profile?.return_period_impacts || [];
    const match = list.find((r) => r.period_years === returnPeriodYears);
    return match?.depth_scale ?? 1.0;
  }, [cityConfig, returnPeriodYears]);

  const storySteps = cityConfig?.profile.ibf_profile?.risk_story_steps || [];
  const activeStory = storySteps[storyStepIndex] ?? null;

  useEffect(() => {
    if (activeModule === "visrisk" && activeStory?.zone_id) {
      setFocusZoneId(activeStory.zone_id);
    } else if (activeModule !== "ibf") {
      setFocusZoneId(null);
    }
  }, [activeModule, activeStory]);

  const handleCorroborate = async (
    poiId: string,
    action: "confirm" | "receded"
  ) => {
    try {
      const updated = await api.corroboratePoi(poiId, action);
      setPois((prev) => prev.map((p) => (p.id === poiId ? updated : p)));
      const logs = await api.listAuditLogs();
      setAuditLogs(logs);
      showToast(
        action === "confirm" ? t.citizen.confirmBtn : t.citizen.recededBtn
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Action failed");
    }
  };

  const handleReviewAction = async (poi: HazardPOI, nextStatus: POIStatus) => {
    try {
      const updated = await api.reviewPoi(poi.id, {
        status: nextStatus,
        actor_role: role,
        actor_name: t.workbench.roles[role],
        assigned_unit: assignedUnitInput || poi.assigned_unit,
        note: moderatorNoteInput,
      });
      setPois((prev) => prev.map((p) => (p.id === poi.id ? updated : p)));
      setModeratorNoteInput("");
      const logs = await api.listAuditLogs();
      setAuditLogs(logs);
      showToast(`${t.status[nextStatus]}: ${poi.title}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Update failed");
    }
  };

  const handleRetriage = async (poiId: string) => {
    setRetriaging(true);
    try {
      const updated = await api.retriagePoi(poiId);
      setPois((prev) => prev.map((p) => (p.id === poiId ? updated : p)));
      const logs = await api.listAuditLogs();
      setAuditLogs(logs);
      showToast(
        `AI Triage: ${updated.verification?.provider}/${updated.verification?.model}`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Retriage failed");
    } finally {
      setRetriaging(false);
    }
  };

  const handlePresetClick = (presetKey: string) => {
    const preset = aiSettings?.presets[presetKey];
    if (!preset) return;
    setAiForm((prev) => ({
      ...prev,
      provider: presetKey,
      base_url: preset.base_url,
      model: preset.model,
      supports_vision: preset.supports_vision,
    }));
    setAiTestResult(null);
  };

  const handleSaveAi = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingAi(true);
    try {
      const updated = await api.updateAiSettings({
        provider: aiForm.provider,
        base_url: aiForm.base_url,
        model: aiForm.model,
        api_key: aiForm.api_key ? aiForm.api_key : undefined,
        supports_vision: aiForm.supports_vision,
      });
      setAiSettings(updated);
      setAiForm((prev) => ({ ...prev, api_key: "" }));
      showToast(`${t.settings.saveAiBtn}: ${updated.provider}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSavingAi(false);
    }
  };

  const handleTestAi = async () => {
    setTestingAi(true);
    setAiTestResult(null);
    try {
      const result = await api.testAiSettings({
        provider: aiForm.provider,
        base_url: aiForm.base_url,
        model: aiForm.model,
        api_key: aiForm.api_key ? aiForm.api_key : undefined,
        supports_vision: aiForm.supports_vision,
      });
      setAiTestResult(result);
    } catch (err) {
      setAiTestResult({
        ok: false,
        provider: aiForm.provider,
        model: aiForm.model,
        message: err instanceof Error ? err.message : "Test request failed",
        latency_ms: null,
      });
    } finally {
      setTestingAi(false);
    }
  };

  const handleResetDemo = async () => {
    setResettingDemo(true);
    try {
      await api.resetDemo();
      await loadAll();
      showToast(t.settings.resetDemoBtn);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Reset failed");
    } finally {
      setResettingDemo(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-100 text-slate-700">
        <div className="flex items-center gap-2.5 text-sm font-medium">
          <RefreshCw className="h-4 w-4 animate-spin text-[#164e87]" />
          <span>Loading Antiflood Workbench...</span>
        </div>
      </div>
    );
  }

  if (loadError || !cityConfig) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-100 p-6">
        <div className="max-w-md rounded-2xl border border-rose-200 bg-white p-6 text-slate-900 shadow-lg">
          <div className="flex items-center gap-2 text-rose-700">
            <AlertTriangle className="h-5 w-5" />
            <h1 className="text-base font-semibold">API Connection Error</h1>
          </div>
          <p className="mt-2 text-sm text-slate-600">
            {loadError || "Unable to load city configuration."}
          </p>
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              loadAll();
            }}
            className="mt-4 rounded-lg bg-[#164e87] px-4 py-2 text-sm font-semibold text-white"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  // Mandatory Tier Selection Gate before entering workspace
  if (activeTier === null) {
    return <RoleGate cityConfig={cityConfig} onSelectTier={handleSelectTier} />;
  }

  const cityName =
    lang === "zh" ? cityConfig.profile.name.zh : cityConfig.profile.name.en;
  const stationName = cityConfig.profile.ibf_profile
    ? lang === "zh"
      ? cityConfig.profile.ibf_profile.station_name_zh
      : cityConfig.profile.ibf_profile.station_name_en
    : cityName;

  const ibf = cityConfig.profile.ibf_profile;
  const fallbackCoords = pickedCoords ?? {
    lat: cityConfig.profile.map.center[1],
    lng: cityConfig.profile.map.center[0],
  };

  const dailyForecast: DailyForecastItem[] = weather?.daily_next_7d || [];
  const activeDay = dailyForecast[selectedForecastIndex] ?? null;

  const totalExposedHouseholds = Object.values(tierExposureCounts).reduce(
    (acc, n) => acc + n,
    0
  );

  const returnPeriods = ibf?.return_period_impacts || [];
  const maxImpactHouseholds = Math.max(
    ...returnPeriods.map((r) => r.exposed_households),
    1
  );

  // ============================================================================
  // LAYER 1: CITIZEN PUBLIC SAFETY COMPANION UI (Airy Sky-Blue Civic Map)
  // ============================================================================
  if (activeTier === "citizen") {
    return (
      <div className="relative flex h-screen flex-col overflow-hidden bg-slate-100 text-slate-900">
        {/* Full-bleed crisp Liberty vector map */}
        <div className="relative flex-1 overflow-hidden">
          <FloodMap
            cityConfig={cityConfig}
            pois={visiblePois}
            selectedPoiId={selectedPoi?.id ?? null}
            onSelectPoi={handleSelectPoi}
            basemapTheme="light"
            showRiskZones={showRiskZones}
            riskOpacity={riskOpacity}
            focusZoneId={focusZoneId}
            resetViewSignal={resetViewSignal}
            pickingMode={pickingMode}
            pickedCoords={pickedCoords}
            onPickCoords={(coords) => {
              setPickedCoords(coords);
              setPickingMode(false);
              setReportOpen(true);
            }}
          />

          {/* Floating Minimal Civic Top Pill */}
          <div className="pointer-events-none absolute left-3 right-14 top-3 z-20 flex flex-wrap items-center justify-between gap-2">
            <div className="pointer-events-auto flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white/95 px-3 py-2 shadow-md backdrop-blur-xs">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#0369a1] text-white">
                <Droplets className="h-4 w-4" />
              </div>
              <span className="text-sm font-bold text-slate-900">
                {cityName} · {t.citizen.titleSuffix}
              </span>
              <span className="flex items-center gap-1 rounded-full bg-sky-50 px-2.5 py-0.5 text-xs font-semibold text-[#0369a1] ring-1 ring-sky-200 tabular-nums">
                <CloudRain className="h-3.5 w-3.5" />
                {!weather
                  ? t.weather.loading
                  : weather.offline_fallback
                  ? t.weather.offline
                  : `${weather.current_precipitation_mm} mm/h`}
              </span>
            </div>

            <div className="pointer-events-auto flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowRiskZones((v) => !v)}
                className={`flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold shadow-sm ${
                  showRiskZones
                    ? "border-sky-300 bg-sky-50 text-[#0369a1]"
                    : "border-slate-200 bg-white text-slate-700"
                }`}
              >
                <Layers className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{t.ibf.riskLayerToggle}</span>
              </button>

              <button
                type="button"
                onClick={() => setLang(lang === "en" ? "zh" : "en")}
                className="flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 shadow-sm hover:bg-slate-50"
              >
                <Globe className="h-3.5 w-3.5 text-[#0369a1]" />
                <span>{lang === "en" ? "EN / 中文" : "中文 / EN"}</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTier(null)}
                className="flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>{t.roleGate.switchRole}</span>
              </button>
            </div>
          </div>

          {/* Picking Banner */}
          {pickingMode && (
            <div className="absolute left-1/2 top-16 z-30 flex -translate-x-1/2 items-center gap-3 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white shadow-xl">
              <span>{t.citizen.pickingHint}</span>
              <button
                type="button"
                onClick={() => {
                  setPickingMode(false);
                  setReportOpen(true);
                }}
                className="rounded-md bg-white/15 px-2.5 py-1 text-xs"
              >
                {t.citizen.cancelPick}
              </button>
            </div>
          )}

          {/* Citizen Public Safety Card (when a POI is clicked) */}
          {selectedPoi && detailOpen && (
            <div className="pointer-events-auto absolute bottom-20 left-3 right-3 z-20 max-h-[56vh] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl sm:left-auto sm:right-3 sm:top-20 sm:bottom-auto sm:w-[360px]">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span
                    className={`inline-block rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                      LIGHT_STATUS_BADGE[selectedPoi.status]
                    }`}
                  >
                    {t.status[selectedPoi.status]}
                  </span>
                  <h2 className="mt-1.5 text-sm font-bold text-slate-900">
                    {selectedPoi.title}
                  </h2>
                  <p className="mt-1 text-xs text-slate-600">
                    {selectedPoi.description || "—"}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setDetailOpen(false)}
                  className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {selectedPoi.photo_url && (
                <img
                  src={resolveAssetUrl(selectedPoi.photo_url) ?? ""}
                  alt={selectedPoi.title}
                  className="mt-3 max-h-40 w-full rounded-xl border border-slate-200 object-cover"
                />
              )}

              <div className="mt-3 flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-xs">
                <span className="text-slate-600">{t.citizen.depthLabel}</span>
                <span className="font-mono font-bold text-slate-900 tabular-nums">
                  {selectedPoi.verification?.estimated_depth_cm ??
                    selectedPoi.reported_depth_cm}{" "}
                  cm
                </span>
              </div>

              {selectedPoi.verification && (
                <div className="mt-3 rounded-xl bg-sky-50 p-3 text-xs text-slate-800">
                  <div className="flex items-center gap-1.5 font-semibold text-[#0369a1]">
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>{t.citizen.aiAdviceTitle}</span>
                  </div>
                  <p className="mt-1 leading-relaxed text-slate-700">
                    {lang === "zh"
                      ? selectedPoi.verification.recommended_action_zh
                      : selectedPoi.verification.recommended_action_en}
                  </p>
                </div>
              )}

              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  onClick={() => handleCorroborate(selectedPoi.id, "confirm")}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800 hover:bg-rose-100"
                >
                  <ThumbsUp className="h-3.5 w-3.5" />
                  <span className="tabular-nums">
                    {t.citizen.confirmBtn} ({selectedPoi.confirm_count})
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => handleCorroborate(selectedPoi.id, "receded")}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span className="tabular-nums">
                    {t.citizen.recededBtn} ({selectedPoi.receded_count})
                  </span>
                </button>
              </div>
            </div>
          )}

          {/* Expandable Active Floods List */}
          {citizenListOpen && (
            <div className="hud-scroll pointer-events-auto absolute bottom-20 left-1/2 z-20 max-h-[50vh] w-[min(420px,calc(100%-24px))] -translate-x-1/2 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-3 shadow-2xl">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <span className="text-xs font-bold text-slate-900">
                  {t.citizen.verifiedListTitle} ({visiblePois.length})
                </span>
                <button
                  type="button"
                  onClick={() => setCitizenListOpen(false)}
                  className="rounded p-1 text-slate-400 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="mt-2 space-y-2">
                {visiblePois.map((poi) => (
                  <button
                    key={poi.id}
                    type="button"
                    onClick={() => handleSelectPoi(poi)}
                    className="w-full rounded-xl border border-slate-200 p-2.5 text-left hover:bg-sky-50/60"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900">
                        {poi.title}
                      </span>
                      <span
                        className={`shrink-0 rounded border px-1.5 py-0.5 text-[11px] font-semibold ${
                          LIGHT_STATUS_BADGE[poi.status]
                        }`}
                      >
                        {t.status[poi.status]}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center gap-3 text-[11px] text-slate-600">
                      <span className="font-mono tabular-nums">
                        {poi.verification?.estimated_depth_cm ??
                          poi.reported_depth_cm}{" "}
                        cm
                      </span>
                      <span>
                        ✓ {poi.confirm_count} · ✕ {poi.receded_count}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Hotlines Popover */}
          {hotlinesOpen && (
            <div className="pointer-events-auto absolute bottom-20 left-1/2 z-20 w-[min(360px,calc(100%-24px))] -translate-x-1/2 rounded-2xl border border-rose-200 bg-white p-4 shadow-2xl">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-xs font-bold text-rose-800">
                  <PhoneCall className="h-4 w-4 text-rose-600" />
                  {t.citizen.hotlinesTitle}
                </span>
                <button
                  type="button"
                  onClick={() => setHotlinesOpen(false)}
                  className="rounded p-1 text-slate-400 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="mt-2.5 grid grid-cols-2 gap-2">
                {cityConfig.profile.emergency_hotlines.map((h) => (
                  <div
                    key={h.number}
                    className="rounded-xl bg-rose-50 p-2.5 text-xs"
                  >
                    <div className="text-slate-600">
                      {lang === "zh" ? h.label_zh : h.label_en}
                    </div>
                    <div className="mt-0.5 font-mono text-base font-bold text-rose-700">
                      {h.number}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Bottom-Center Civic Floating Dock */}
          <div className="pointer-events-auto absolute bottom-4 left-1/2 z-20 flex -translate-x-1/2 items-center gap-2 rounded-2xl border border-slate-200 bg-white/95 p-1.5 shadow-xl backdrop-blur-xs">
            <button
              type="button"
              onClick={() => {
                setCitizenListOpen(false);
                setHotlinesOpen(false);
                setReportOpen(true);
              }}
              className="flex items-center gap-1.5 rounded-xl bg-[#0369a1] px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-sky-800"
            >
              <Plus className="h-4 w-4" />
              <span>{t.citizen.reportBtn}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setHotlinesOpen(false);
                setCitizenListOpen((v) => !v);
              }}
              className="flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              <List className="h-4 w-4 text-[#0369a1]" />
              <span>
                {t.citizen.activeFloodsBtn} ({visiblePois.length})
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                setCitizenListOpen(false);
                setHotlinesOpen((v) => !v);
              }}
              className="flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50"
            >
              <PhoneCall className="h-4 w-4" />
              <span className="hidden sm:inline">{t.citizen.hotlinesBtn}</span>
            </button>
          </div>
        </div>

        {toast && (
          <div className="fixed bottom-20 right-4 z-50 rounded-xl bg-slate-900 px-4 py-2 text-xs font-medium text-white shadow-lg">
            {toast}
          </div>
        )}

        {reportOpen && (
          <CitizenReportModal
            profile={cityConfig.profile}
            coords={fallbackCoords}
            theme="light"
            onRequestMapPick={() => {
              setReportOpen(false);
              setPickingMode(true);
            }}
            onUpdateCoords={(coords) => setPickedCoords(coords)}
            onClose={() => setReportOpen(false)}
            onCreated={async (created) => {
              setReportOpen(false);
              setPois((prev) => [created, ...prev]);
              const logs = await api.listAuditLogs();
              setAuditLogs(logs);
              showToast(t.reportModal.successTitle);
            }}
          />
        )}
      </div>
    );
  }

  // ============================================================================
  // LAYERS 2 & 3: FIELD COLLABORATOR (Teal BIPAD) & GOVERNANCE (Crimson BIPAD)
  // ============================================================================
  const isGov = activeTier === "governance";
  const isLightPortal = activeModule === "incidents";
  const brandPrimaryBg = isGov ? "bg-[#164e87]" : "bg-[#0c4a6e]";
  const brandAccentBg = isGov ? "bg-[#d93848]" : "bg-[#0e7490]";
  const brandAccentText = isGov ? "text-[#b91c1c]" : "text-[#0e7490]";
  const railActiveCls = isGov
    ? "bg-[#c82333] text-white shadow-xs"
    : "bg-[#0e7490] text-white shadow-xs";

  const railItems = isGov
    ? ([
        {
          key: "incidents" as ModuleKey,
          label: t.rail.incidents,
          icon: AlertTriangle,
          badge: incidentKpis.pending,
        },
        { key: "ibf" as ModuleKey, label: t.rail.ibf, icon: Activity },
        { key: "visrisk" as ModuleKey, label: t.rail.visrisk, icon: BarChart3 },
        { key: "settings" as ModuleKey, label: t.rail.settings, icon: Sliders },
      ] as const)
    : ([
        {
          key: "incidents" as ModuleKey,
          label: t.rail.fieldQueue,
          icon: AlertTriangle,
          badge: incidentKpis.pending,
        },
        { key: "ibf" as ModuleKey, label: t.rail.ibf, icon: Activity },
      ] as const);

  return (
    <div
      className={`flex h-screen flex-col overflow-hidden ${
        isLightPortal
          ? "bg-slate-100 text-slate-900"
          : "bg-[var(--bg-canvas)] text-[var(--text-primary)]"
      }`}
    >
      {/* Analytical Top Bar ONLY shown in Dark IbF / VisRisk / Settings modes; BIPAD Incidents mode uses full-height portal layout like Reference */}
      {!isLightPortal && (
        <header className="z-30 flex h-12 shrink-0 items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--surface-rail)] px-3 sm:px-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-sky-500/20 text-[var(--accent-cyan)] ring-1 ring-sky-400/30">
              <Droplets className="h-4 w-4" />
            </div>
            <div className="flex min-w-0 items-center gap-2">
              <span className="truncate text-sm font-semibold text-white">
                {cityName}
              </span>
              <span className="hidden text-xs text-slate-400 sm:inline">·</span>
              <span className="hidden truncate text-xs font-medium text-[var(--accent-cyan)] md:inline">
                {stationName}
              </span>
            </div>
            <div className="hidden items-center gap-1.5 rounded-md border border-emerald-400/30 bg-emerald-500/15 px-2 py-0.5 text-xs font-medium text-emerald-200 sm:flex tabular-nums">
              <CloudRain className="h-3.5 w-3.5" />
              <span>
                {!weather
                  ? t.weather.loading
                  : weather.offline_fallback
                  ? t.weather.offline
                  : `${t.weather.live}: ${weather.current_precipitation_mm} mm/h`}
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() =>
                setBasemapTheme((m) => (m === "dark" ? "light" : "dark"))
              }
              className="hidden items-center gap-1 rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-slate-700 sm:flex"
            >
              {basemapTheme === "dark" ? (
                <Sun className="h-3.5 w-3.5 text-amber-300" />
              ) : (
                <Moon className="h-3.5 w-3.5 text-sky-300" />
              )}
              <span className="hidden lg:inline">
                {basemapTheme === "dark"
                  ? t.header.themeLight
                  : t.header.themeDark}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setLang(lang === "en" ? "zh" : "en")}
              className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1 text-xs font-semibold text-slate-200 hover:bg-slate-700"
            >
              <Globe className="h-3.5 w-3.5 text-[var(--accent-cyan)]" />
              <span>{lang === "en" ? "EN / 中文" : "中文 / EN"}</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTier(null)}
              className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1 text-xs font-semibold text-slate-200 hover:bg-slate-700"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{t.roleGate.switchRole}</span>
            </button>
          </div>
        </header>
      )}

      {/* Main Content Area + Right Vertical Rail */}
      <div className="flex flex-1 flex-col overflow-hidden md:flex-row">
        {/* Left BIPAD Portal Panel in `incidents` mode (matching image_yCQcYIb.png!) */}
        {isLightPortal && (
          <aside className="z-20 flex max-h-[52vh] w-full shrink-0 flex-col border-b border-slate-200 bg-[#f3f4f6] text-slate-900 md:max-h-none md:w-[392px] md:border-b-0 md:border-r">
            {/* Signature BIPAD Split Header */}
            <div className="grid grid-cols-12 text-white">
              <div
                className={`col-span-5 flex items-center gap-2 px-3 py-2.5 ${brandPrimaryBg}`}
              >
                <Droplets className="h-4 w-4 shrink-0" />
                <span className="truncate text-sm font-bold tracking-tight">
                  {isGov ? t.bipad.portalName : t.bipad.fieldOpsName}
                </span>
              </div>
              <div
                className={`col-span-7 flex items-center justify-between px-3 py-2.5 ${brandAccentBg}`}
              >
                <span className="truncate text-sm font-semibold">
                  {cityName}
                </span>
                {!isGov && (
                  <select
                    value={role}
                    onChange={(e) => setRole(e.target.value as WorkbenchRole)}
                    className="rounded border border-cyan-300/40 bg-[#083344] px-2 py-0.5 text-base font-semibold text-white focus:outline-none md:text-[11px]"
                  >
                    <option value="field_verifier" className="text-slate-900">
                      {t.workbench.roles.field_verifier}
                    </option>
                    <option value="rescue_unit" className="text-slate-900">
                      {t.workbench.roles.rescue_unit}
                    </option>
                  </select>
                )}
              </div>
            </div>

            {/* Metadata Strip */}
            <div className="border-b border-slate-200 bg-[#f3f4f6] px-4 py-2 text-[11px] text-slate-600">
              <div className="flex items-center justify-between gap-2">
                <span>
                  <strong className="text-slate-800">
                    {t.bipad.dataSourcesLabel}:
                  </strong>{" "}
                  {t.bipad.dataSourcesValue}
                </span>
                <span className="font-mono font-semibold text-slate-800 tabular-nums">
                  {weather && !weather.offline_fallback
                    ? `${weather.current_precipitation_mm} mm/h`
                    : ""}
                </span>
              </div>
            </div>

            {/* BIPAD 5-Metric KPI Grid */}
            <div className="grid grid-cols-5 gap-1 border-b border-slate-200 bg-[#f3f4f6] px-3 py-3 text-center">
              {[
                [t.workbench.kpiTotal, incidentKpis.total],
                [t.workbench.kpiPending, incidentKpis.pending],
                [t.workbench.kpiVerified, incidentKpis.verified],
                [t.workbench.kpiResponding, incidentKpis.responding],
                [t.workbench.kpiResolved, incidentKpis.resolved],
              ].map(([label, val]) => (
                <div key={String(label)}>
                  <div
                    className={`font-mono text-xl font-medium tabular-nums ${brandAccentText}`}
                  >
                    {val}
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-600">
                    {label}
                  </div>
                </div>
              ))}
            </div>

            {/* BIPAD White Sub-Tabs (`Incidents` | `Audit Log` + Scope Filter) */}
            <div className="flex items-center justify-between border-b border-slate-200 bg-white px-3">
              <div className="flex items-center gap-4">
                <button
                  type="button"
                  onClick={() => setIncidentsSubtab("queue")}
                  className={`flex items-center gap-1.5 border-b-2 py-2.5 text-xs font-bold transition ${
                    incidentsSubtab === "queue"
                      ? isGov
                        ? "border-[#d93848] text-slate-900"
                        : "border-[#0e7490] text-slate-900"
                      : "border-transparent text-slate-500 hover:text-slate-800"
                  }`}
                >
                  <span className={`font-mono text-sm tabular-nums ${brandAccentText}`}>
                    {visiblePois.length}
                  </span>
                  <span>{t.workbench.queueTab}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIncidentsSubtab("audit")}
                  className={`flex items-center gap-1 border-b-2 py-2.5 text-xs font-semibold transition ${
                    incidentsSubtab === "audit"
                      ? isGov
                        ? "border-[#d93848] text-slate-900"
                        : "border-[#0e7490] text-slate-900"
                      : "border-transparent text-slate-500 hover:text-slate-800"
                  }`}
                >
                  <History className="h-3.5 w-3.5" />
                  <span>{t.workbench.auditTab}</span>
                </button>
              </div>

              {incidentsSubtab === "queue" && (
                <button
                  type="button"
                  onClick={() =>
                    setIncidentScope((s) => (s === "all" ? "public" : "all"))
                  }
                  className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                >
                  {incidentScope === "all"
                    ? t.workbench.viewAll
                    : t.workbench.viewPublic}
                </button>
              )}
            </div>

            {/* White BIPAD Incident Feed */}
            <div className="hud-scroll flex-1 space-y-2.5 overflow-y-auto bg-[#f3f4f6] p-3">
              {incidentsSubtab === "queue" ? (
                visiblePois.length === 0 ? (
                  <p className="py-10 text-center text-xs text-slate-500">
                    {t.citizen.noPublicPois}
                  </p>
                ) : (
                  visiblePois.map((poi) => {
                    const selected = selectedPoi?.id === poi.id && detailOpen;
                    return (
                      <div
                        key={poi.id}
                        className={`rounded-lg bg-white p-3 shadow-xs transition ${
                          selected
                            ? isGov
                              ? "ring-2 ring-[#d93848]"
                              : "ring-2 ring-[#0e7490]"
                            : "border border-slate-200/80 hover:border-slate-300"
                        }`}
                      >
                        <div className="flex items-start gap-2.5">
                          <div
                            className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-white"
                            style={{
                              backgroundColor:
                                STATUS_DOT[poi.status] || "#64748b",
                            }}
                          >
                            <Droplets className="h-3.5 w-3.5" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-start justify-between gap-2">
                              <h3 className="text-xs font-bold leading-snug text-slate-900">
                                {poi.title}
                              </h3>
                              <span className="shrink-0 font-mono text-[11px] font-semibold text-slate-500 tabular-nums">
                                {poi.verification?.estimated_depth_cm ??
                                  poi.reported_depth_cm}
                                cm
                              </span>
                            </div>
                            <div className="mt-1 text-[11px] text-slate-600">
                              {poi.risk_zone_id
                                ? lang === "zh"
                                  ? poi.risk_zone_name_zh
                                  : poi.risk_zone_name_en
                                : cityName}
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                              <span>
                                {t.bipad.sourcePrefix}:{" "}
                                <strong className="font-medium text-slate-700">
                                  {poi.reporter_name}
                                </strong>
                              </span>
                              <span>·</span>
                              <span>
                                {t.bipad.statusPrefix}:{" "}
                                <strong className="font-semibold text-slate-800">
                                  {t.status[poi.status]}
                                </strong>
                              </span>
                            </div>

                            <div className="mt-2.5 flex flex-wrap items-center gap-4 border-t border-slate-100 pt-2">
                              <button
                                type="button"
                                onClick={() => handleSelectPoi(poi)}
                                className={`text-[11px] font-bold tracking-wide uppercase hover:underline ${brandAccentText}`}
                              >
                                {isGov
                                  ? t.bipad.goToTriage
                                  : t.bipad.verifyDispatchLink}
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  handleCorroborate(poi.id, "confirm")
                                }
                                className="text-[11px] font-semibold uppercase text-slate-600 hover:text-slate-900"
                              >
                                {t.bipad.corroborateLink} (✓{poi.confirm_count})
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )
              ) : auditLogs.length === 0 ? (
                <p className="py-10 text-center text-xs text-slate-500">
                  {t.workbench.auditEmpty}
                </p>
              ) : (
                auditLogs.map((log) => (
                  <div
                    key={log.id}
                    className="rounded-lg border border-slate-200 bg-white p-3 text-xs"
                  >
                    <div className="flex items-center justify-between font-semibold text-slate-900">
                      <span>
                        {log.actor_name} ({log.actor_role})
                      </span>
                      <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                        {new Date(log.created_at).toLocaleTimeString()}
                      </span>
                    </div>
                    {log.poi_title && (
                      <div className={`mt-0.5 text-[11px] font-semibold ${brandAccentText}`}>
                        {log.poi_title}
                      </div>
                    )}
                    <div className="mt-1 text-[11px] text-slate-600">
                      {log.note}
                    </div>
                  </div>
                ))
              )}
            </div>
          </aside>
        )}

        {/* Map & Floating HUD Canvas */}
        <div className="relative flex-1 overflow-hidden">
          <FloodMap
            cityConfig={cityConfig}
            pois={visiblePois}
            selectedPoiId={selectedPoi?.id ?? null}
            onSelectPoi={handleSelectPoi}
            basemapTheme={basemapTheme}
            showRiskZones={showRiskZones}
            riskOpacity={riskOpacity}
            returnPeriodScale={
              activeModule === "visrisk" ? activeReturnPeriodScale : 1
            }
            focusZoneId={focusZoneId}
            resetViewSignal={resetViewSignal}
            pickingMode={pickingMode}
            pickedCoords={pickedCoords}
            onPickCoords={(coords) => {
              setPickedCoords(coords);
              setPickingMode(false);
              setReportOpen(true);
            }}
          />

          {/* Picking Mode Banner */}
          {pickingMode && (
            <div className="absolute left-1/2 top-14 z-40 flex -translate-x-1/2 items-center gap-3 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white shadow-2xl">
              <span>{t.citizen.pickingHint}</span>
              <button
                type="button"
                onClick={() => {
                  setPickingMode(false);
                  setReportOpen(true);
                }}
                className="rounded-md bg-white/15 px-2.5 py-1 text-xs"
              >
                {t.citizen.cancelPick}
              </button>
            </div>
          )}

          {/* BIPAD Light Map Floating Controls (`incidents` mode) */}
          {isLightPortal && (
            <>
              {/* Top-Center White Map Utility Toolbar (matching image_yCQcYIb.png) */}
              <div className="pointer-events-auto absolute left-1/2 top-3 z-20 hidden -translate-x-1/2 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 shadow-md sm:flex">
                <button
                  type="button"
                  onClick={() => setShowRiskZones((v) => !v)}
                  className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold ${
                    showRiskZones
                      ? isGov
                        ? "bg-rose-50 text-[#b91c1c] ring-1 ring-rose-200"
                        : "bg-teal-50 text-[#0f5156] ring-1 ring-teal-200"
                      : "text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  <Layers className="h-3.5 w-3.5" />
                  <span>{t.ibf.riskLayerToggle}</span>
                </button>
                <div className="h-4 w-px bg-slate-200" />
                <button
                  type="button"
                  onClick={() =>
                    setBasemapTheme((m) => (m === "light" ? "dark" : "light"))
                  }
                  className="flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                >
                  {basemapTheme === "light" ? (
                    <Moon className="h-3.5 w-3.5" />
                  ) : (
                    <Sun className="h-3.5 w-3.5 text-amber-500" />
                  )}
                  <span>
                    {basemapTheme === "light"
                      ? t.header.themeDark
                      : t.header.themeLight}
                  </span>
                </button>
                <div className="h-4 w-px bg-slate-200" />
                <button
                  type="button"
                  onClick={() => {
                    setFocusZoneId(null);
                    setResetViewSignal((n) => n + 1);
                  }}
                  className="flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                >
                  <MapPin className="h-3.5 w-3.5" />
                  <span>{t.bipad.fitCity}</span>
                </button>
                <div className="h-4 w-px bg-slate-200" />
                <button
                  type="button"
                  onClick={() => loadAll()}
                  className="flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>{t.bipad.refresh}</span>
                </button>
              </div>

              {/* Top-Right Compact EN / 中文 Pill */}
              <div className="pointer-events-auto absolute right-14 top-3 z-20 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setLang(lang === "en" ? "zh" : "en")}
                  className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-800 shadow-md hover:bg-slate-50"
                >
                  <Globe className="h-3.5 w-3.5 text-[#164e87]" />
                  <span>{lang === "en" ? "EN / 中文" : "中文 / EN"}</span>
                </button>
              </div>

              {/* Bottom-Left Floating White Hazards Legend (matching image_yCQcYIb.png) */}
              <div className="pointer-events-auto absolute bottom-3 left-3 z-20 hidden rounded-lg border border-slate-200 bg-white/95 px-3.5 py-2.5 text-xs text-slate-800 shadow-md md:block">
                <div className="font-bold text-slate-900">
                  {t.bipad.legendTitle}
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[11px]">
                  {(
                    [
                      ["verified", "#dc2626"],
                      ["pending_review", "#e5a93c"],
                      ["responding", "#0369a1"],
                      ["resolved", "#15803d"],
                    ] as const
                  ).map(([st, hex]) => (
                    <span key={st} className="flex items-center gap-1.5">
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: hex }}
                      />
                      <span>{t.status[st]}</span>
                    </span>
                  ))}
                </div>
              </div>

              {/* Bottom-Right Report Incident CTA + Phone Circle (matching image_yCQcYIb.png) */}
              {!detailOpen && (
                <div className="pointer-events-auto absolute bottom-10 right-4 z-20 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setReportOpen(true)}
                    className={`flex items-center gap-2 rounded-full px-4 py-2 text-xs font-bold text-white shadow-lg transition hover:brightness-110 ${brandAccentBg}`}
                  >
                    <Plus className="h-4 w-4" />
                    <span>{t.bipad.reportFab}</span>
                  </button>
                </div>
              )}

              {/* Companion White AI Triage & Governance Drawer when an incident is selected */}
              {selectedPoi && detailOpen && (
                <section className="hud-scroll pointer-events-auto absolute bottom-11 left-3 right-3 top-14 z-30 flex flex-col overflow-y-auto rounded-xl border border-slate-200 bg-white p-4 text-slate-900 shadow-2xl sm:left-auto sm:right-14 sm:w-[392px]">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div
                        className={`flex items-center gap-1.5 text-xs font-bold ${brandAccentText}`}
                      >
                        <ShieldAlert className="h-4 w-4" />
                        <span>{t.workbench.aiCardTitle}</span>
                      </div>
                      <h3 className="mt-1 text-sm font-bold text-slate-900">
                        {selectedPoi.title}
                      </h3>
                      <p className="mt-0.5 text-xs text-slate-600">
                        {selectedPoi.description || "—"}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setDetailOpen(false)}
                      aria-label="Close detail"
                      className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  {selectedPoi.photo_url ? (
                    <img
                      src={resolveAssetUrl(selectedPoi.photo_url) ?? ""}
                      alt={selectedPoi.title}
                      className="mt-3 max-h-40 w-full rounded-xl border border-slate-200 object-cover"
                    />
                  ) : (
                    <div className="mt-3 flex items-center gap-2.5 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-3 py-2.5 text-xs text-slate-600">
                      <Camera className="h-4 w-4 shrink-0 text-slate-400" />
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-800">
                          {t.workbench.noPhotoSlot}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {t.workbench.noPhotoHint}
                        </div>
                      </div>
                    </div>
                  )}

                  {selectedPoi.verification && (
                    <div className="mt-3 space-y-2.5 rounded-xl bg-slate-50 p-3 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="flex items-center gap-1 font-bold text-[#164e87]">
                          <Sparkles className="h-3.5 w-3.5" />
                          <span>
                            {selectedPoi.verification.provider} /{" "}
                            {selectedPoi.verification.model}
                          </span>
                        </span>
                        <button
                          type="button"
                          disabled={retriaging}
                          onClick={() => handleRetriage(selectedPoi.id)}
                          className="flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-60"
                        >
                          <RefreshCw
                            className={`h-3 w-3 ${
                              retriaging ? "animate-spin" : ""
                            }`}
                          />
                          <span>
                            {retriaging
                              ? t.workbench.retriaging
                              : t.workbench.retriageBtn}
                          </span>
                        </button>
                      </div>

                      <div className="grid grid-cols-3 gap-2">
                        <div className="rounded-lg bg-white p-2 ring-1 ring-slate-200/80">
                          <div className="text-[11px] text-slate-500">
                            {t.workbench.credibility}
                          </div>
                          <div className="mt-0.5 font-mono text-sm font-bold text-slate-900 tabular-nums">
                            {selectedPoi.verification.credibility_score}/100
                          </div>
                        </div>
                        <div className="rounded-lg bg-white p-2 ring-1 ring-slate-200/80">
                          <div className="text-[11px] text-slate-500">
                            {t.workbench.priorityBoost}
                          </div>
                          <div className="mt-0.5 font-mono text-sm font-bold text-rose-700 tabular-nums">
                            +{selectedPoi.verification.risk_boost}
                          </div>
                        </div>
                        <div className="rounded-lg bg-white p-2 ring-1 ring-slate-200/80">
                          <div className="text-[11px] text-slate-500">
                            {t.workbench.rainfallAtPin}
                          </div>
                          <div className="mt-0.5 font-mono text-sm font-bold text-[#0369a1] tabular-nums">
                            {selectedPoi.verification.weather_precipitation_mm.toFixed(
                              1
                            )}{" "}
                            mm
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        <span className="rounded bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 ring-1 ring-slate-200">
                          {selectedPoi.verification.used_vision
                            ? t.workbench.visionUsed
                            : t.workbench.textForensicsMode}
                        </span>
                        <span className="rounded bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 ring-1 ring-slate-200">
                          {selectedPoi.verification.exif_present
                            ? t.workbench.exifPresent
                            : t.workbench.exifMissing}
                        </span>
                        {selectedPoi.verification.duplicate_detected ? (
                          <span className="rounded bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-800">
                            {t.workbench.duplicateAlert}
                          </span>
                        ) : (
                          <span className="rounded bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                            {t.workbench.uniqueImage}
                          </span>
                        )}
                      </div>

                      <p className="leading-relaxed text-slate-700">
                        {lang === "zh"
                          ? selectedPoi.verification.summary_zh
                          : selectedPoi.verification.summary_en}
                      </p>
                      <p className="font-semibold text-[#164e87]">
                        {lang === "zh"
                          ? selectedPoi.verification.recommended_action_zh
                          : selectedPoi.verification.recommended_action_en}
                      </p>

                      {selectedPoi.verification.fallback_reason && (
                        <p className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-900">
                          {t.workbench.fallbackNotice}:{" "}
                          {selectedPoi.verification.fallback_reason}
                        </p>
                      )}
                    </div>
                  )}

                  {/* Moderator / Field Dispatch Actions */}
                  <div className="mt-3 space-y-2 border-t border-slate-200 pt-3">
                    {isGov && (
                      <div className="flex items-center justify-between text-[11px] text-slate-600">
                        <span className="font-semibold">
                          {t.workbench.roleLabel}
                        </span>
                        <select
                          value={role}
                          onChange={(e) =>
                            setRole(e.target.value as WorkbenchRole)
                          }
                          className="rounded-md border border-slate-300 bg-white px-2 py-1 text-base font-semibold text-slate-800 focus:outline-none md:text-xs"
                        >
                          <option value="field_verifier">
                            {t.workbench.roles.field_verifier}
                          </option>
                          <option value="rescue_unit">
                            {t.workbench.roles.rescue_unit}
                          </option>
                          <option value="command_admin">
                            {t.workbench.roles.command_admin}
                          </option>
                        </select>
                      </div>
                    )}
                    <input
                      type="text"
                      value={assignedUnitInput}
                      onChange={(e) => setAssignedUnitInput(e.target.value)}
                      placeholder={t.workbench.assignedUnitPlaceholder}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-base text-slate-900 placeholder:text-slate-400 focus:border-[#0369a1] focus:outline-none md:text-xs"
                    />
                    <input
                      type="text"
                      value={moderatorNoteInput}
                      onChange={(e) => setModeratorNoteInput(e.target.value)}
                      placeholder={t.workbench.moderatorNotePlaceholder}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-base text-slate-900 placeholder:text-slate-400 focus:border-[#0369a1] focus:outline-none md:text-xs"
                    />

                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() =>
                          handleReviewAction(selectedPoi, "verified")
                        }
                        className={`flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                          selectedPoi.status === "pending_review"
                            ? `${brandAccentBg} text-white hover:brightness-110`
                            : "border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                        }`}
                      >
                        <ShieldCheck className="h-3.5 w-3.5" />
                        <span>{t.workbench.actions.approve}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleReviewAction(selectedPoi, "responding")
                        }
                        className={`flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                          selectedPoi.status === "verified"
                            ? `${brandAccentBg} text-white hover:brightness-110`
                            : "border border-sky-300 bg-sky-50 text-[#0369a1] hover:bg-sky-100"
                        }`}
                      >
                        <Truck className="h-3.5 w-3.5" />
                        <span>{t.workbench.actions.claim}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleReviewAction(selectedPoi, "resolved")
                        }
                        className="flex items-center justify-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>{t.workbench.actions.resolve}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleReviewAction(selectedPoi, "rejected")
                        }
                        className="flex items-center justify-center gap-1.5 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800 hover:bg-rose-100"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        <span>{t.workbench.actions.reject}</span>
                      </button>
                    </div>
                  </div>
                </section>
              )}
            </>
          )}

          {/* ==================== MODULE: IbF ANALYTICAL HUD ==================== */}
          {activeModule === "ibf" && (
            <>
              <div className="pointer-events-none absolute left-3 top-3 z-20 flex max-w-[calc(100%-24px)] flex-col items-start gap-2.5 xl:flex-row">
                <div className="pointer-events-auto w-full max-w-[344px] space-y-2 sm:w-[344px]">
                  <div className="hud-glass overflow-hidden rounded-xl shadow-2xl">
                    <div className="flex items-center justify-between px-3 py-2 text-xs font-semibold text-white">
                      <span>{t.ibf.summaryTitle}</span>
                      {focusZoneId && (
                        <button
                          type="button"
                          onClick={() => {
                            setFocusZoneId(null);
                            setResetViewSignal((n) => n + 1);
                          }}
                          className="text-[11px] font-medium text-[var(--accent-cyan)] hover:underline"
                        >
                          {t.ibf.clearFilter}
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-3 border-y border-slate-700/70 bg-slate-800/90 px-3 py-1 text-[11px] font-semibold text-cyan-200">
                      <span className="col-span-2">{t.ibf.colMunicipality}</span>
                      <span className="text-right">{t.ibf.colZones}</span>
                    </div>
                    <div className="grid grid-cols-3 items-center px-3 py-2 text-xs text-slate-100">
                      <span className="col-span-2 font-medium">
                        {cityName} · {t.ibf.allBasins}
                      </span>
                      <span className="text-right font-mono tabular-nums text-cyan-200">
                        {cityConfig.risk_zones.features.length}
                      </span>
                    </div>
                  </div>

                  <div className="hud-glass flex overflow-hidden rounded-xl shadow-2xl">
                    <div className="flex w-[104px] shrink-0 flex-col border-r border-[var(--border-subtle)] bg-slate-950/40">
                      {(
                        [
                          ["existing", t.ibf.tabs.existing],
                          ["exposed", t.ibf.tabs.exposed],
                          ["impacted", t.ibf.tabs.impacted],
                        ] as const
                      ).map(([tabKey, label]) => (
                        <button
                          key={tabKey}
                          type="button"
                          onClick={() => setIbfTab(tabKey)}
                          className={`border-b border-[var(--border-subtle)] px-2.5 py-2.5 text-left text-xs font-semibold leading-snug transition last:border-b-0 ${
                            ibfTab === tabKey
                              ? "bg-[var(--accent-cyan)]/90 text-slate-950"
                              : "text-slate-300 hover:bg-slate-800/60"
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>

                    <div className="flex-1 p-3 text-xs">
                      {ibfTab === "existing" && (
                        <div className="space-y-2">
                          <div>
                            <div className="flex items-center justify-between text-[11px] font-medium text-slate-300">
                              <span>{t.ibf.riskScoreLabel}</span>
                              <span className="font-mono font-bold text-white tabular-nums">
                                {(ibf?.overall_risk_score ?? 5.5).toFixed(2)}
                              </span>
                            </div>
                            <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-800">
                              <div
                                className="h-full rounded-full bg-gradient-to-r from-emerald-400 via-amber-400 to-rose-500"
                                style={{
                                  width: `${Math.min(
                                    100,
                                    ((ibf?.overall_risk_score ?? 5.5) / 10) * 100
                                  )}%`,
                                }}
                              />
                            </div>
                          </div>

                          <div className="space-y-1.5 border-t border-slate-700/60 pt-2">
                            {[
                              [t.ibf.hazardExposure, ibf?.hazard_exposure ?? 6.5, "#d9532f"],
                              [t.ibf.vulnerability, ibf?.vulnerability ?? 5.2, "#e5a93c"],
                              [t.ibf.copingDeficit, ibf?.lack_of_coping_capacity ?? 4.0, "#56b4d3"],
                            ].map(([label, score, barColor]) => (
                              <div key={String(label)}>
                                <div className="flex items-center justify-between text-[11px] text-slate-300">
                                  <span>{label}</span>
                                  <span className="font-mono tabular-nums text-slate-200">
                                    {Number(score).toFixed(1)}
                                  </span>
                                </div>
                                <div className="mt-0.5 h-1 w-full rounded-full bg-slate-800">
                                  <div
                                    className="h-full rounded-full"
                                    style={{
                                      width: `${Math.min(100, Number(score) * 10)}%`,
                                      backgroundColor: String(barColor),
                                    }}
                                  />
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {ibfTab === "exposed" && (
                        <div className="space-y-2">
                          <div className="text-[11px] text-slate-400">
                            {t.ibf.exposedHouseholds}
                          </div>
                          <div className="font-mono text-2xl font-bold text-[var(--accent-cyan-bright)] tabular-nums">
                            {totalExposedHouseholds.toLocaleString()}
                          </div>
                          <div className="space-y-1 border-t border-slate-700/60 pt-2 text-[11px] text-slate-300">
                            {cityConfig.risk_zones.features.slice(0, 3).map((feat) => {
                              const p = feat.properties || {};
                              return (
                                <button
                                  key={String(p.zone_id)}
                                  type="button"
                                  onClick={() => setFocusZoneId(String(p.zone_id))}
                                  className="flex w-full items-center justify-between rounded px-1 py-0.5 text-left hover:bg-slate-800/70"
                                >
                                  <span className="truncate pr-2">
                                    {lang === "zh" ? p.name_zh : p.name_en}
                                  </span>
                                  <span className="font-mono tabular-nums text-amber-300">
                                    {Number(p.exposed_households || 0).toLocaleString()}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {ibfTab === "impacted" && (
                        <div className="space-y-2">
                          <div className="text-[11px] text-slate-400">
                            {t.ibf.impactedSubTitle}
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <div className="rounded-lg bg-slate-900/80 p-2">
                              <div className="text-[11px] text-slate-400">
                                {t.ibf.activeCrowdSignals}
                              </div>
                              <div className="mt-0.5 font-mono text-lg font-bold text-rose-300 tabular-nums">
                                {incidentKpis.verified + incidentKpis.responding}
                              </div>
                            </div>
                            <div className="rounded-lg bg-slate-900/80 p-2">
                              <div className="text-[11px] text-slate-400">
                                {t.workbench.kpiPending}
                              </div>
                              <div className="mt-0.5 font-mono text-lg font-bold text-amber-300 tabular-nums">
                                {incidentKpis.pending}
                              </div>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleSwitchModule("incidents")}
                            className="w-full rounded-lg border border-cyan-400/40 bg-cyan-500/15 py-1.5 text-center text-xs font-semibold text-cyan-200 hover:bg-cyan-500/25"
                          >
                            {t.rail.incidents} →
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Unobtrusive Future Risk Data Baseline Note */}
                  <div className="hud-glass rounded-lg px-2.5 py-1.5 text-[11px] text-slate-300">
                    {t.ibf.baselineBadge}
                  </div>
                </div>

                {/* 5-Tier Colored Risk Pill Stack */}
                <div className="hud-glass pointer-events-auto rounded-xl p-2 shadow-xl xl:w-[158px]">
                  <div className="mb-1.5 text-[11px] font-semibold text-slate-200">
                    {t.ibf.riskTierStackTitle}
                  </div>
                  <div className="flex flex-wrap gap-1.5 xl:flex-col">
                    {RISK_TIER_META.map((tier) => {
                      const active = selectedTierFilter === tier.key;
                      const count = tierExposureCounts[tier.key];
                      return (
                        <button
                          key={tier.key}
                          type="button"
                          onClick={() =>
                            setSelectedTierFilter((prev) =>
                              prev === tier.key ? null : tier.key
                            )
                          }
                          style={{ backgroundColor: tier.color }}
                          className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-1 text-left shadow-sm transition ${tier.textClass} ${
                            active
                              ? "ring-2 ring-white scale-[1.02]"
                              : "opacity-95 hover:opacity-100"
                          }`}
                        >
                          <span className="font-mono text-xs font-bold tabular-nums sm:text-sm">
                            {count.toLocaleString()}
                          </span>
                          <span className="text-[11px] font-medium leading-tight">
                            {t.riskTiers[tier.key]}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Top-Right Legend & Opacity */}
              <div className="pointer-events-auto absolute right-3 top-[116px] z-20 hidden w-[216px] flex-col gap-2.5 sm:flex">
                <div className="hud-glass rounded-xl p-3 text-xs shadow-xl">
                  <div className="font-semibold tracking-wide text-slate-200">
                    {t.ibf.legendRiskScore}
                  </div>
                  <div className="mt-2 space-y-1.5">
                    {RISK_TIER_META.map((tier) => (
                      <div
                        key={tier.key}
                        className="flex items-center justify-between text-[11px]"
                      >
                        <span className="text-slate-300">
                          {t.riskTiers[tier.key]} ({tier.range})
                        </span>
                        <span
                          className="h-2.5 w-2.5 rounded-full"
                          style={{ backgroundColor: tier.color }}
                        />
                      </div>
                    ))}
                  </div>
                </div>

                <div className="hud-glass rounded-xl p-3 text-xs shadow-xl">
                  <div className="font-semibold tracking-wide text-slate-200">
                    {t.ibf.legendFloodDepth}
                  </div>
                  <div className="mt-2 grid grid-cols-3 overflow-hidden rounded-md text-center text-[11px] font-semibold">
                    <div className="bg-[var(--risk-high)] py-1 text-white">
                      {t.ibf.depthHigh}
                    </div>
                    <div className="bg-[var(--risk-medium)] py-1 text-slate-950">
                      {t.ibf.depthMed}
                    </div>
                    <div className="bg-[var(--risk-very-low)] py-1 text-white">
                      {t.ibf.depthLow}
                    </div>
                  </div>
                  <div className="mt-2.5 flex items-center justify-between border-t border-slate-700/60 pt-2">
                    <button
                      type="button"
                      onClick={() => setShowRiskZones((v) => !v)}
                      className={`flex items-center gap-1 text-[11px] font-medium ${
                        showRiskZones ? "text-[var(--accent-cyan)]" : "text-slate-400"
                      }`}
                    >
                      <Layers className="h-3.5 w-3.5" />
                      <span>{t.ibf.riskLayerToggle}</span>
                    </button>
                    <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                      {Math.round(riskOpacity * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={riskOpacity}
                    onChange={(e) => setRiskOpacity(Number(e.target.value))}
                    className="mt-1 w-full accent-[#56b4d3]"
                  />
                </div>
              </div>

              {/* 7-Day Forecast Timeline Scrubber */}
              {dailyForecast.length > 0 && (
                <div className="hud-glass pointer-events-auto absolute bottom-3 left-1/2 z-20 hidden w-[min(640px,calc(100%-32px))] -translate-x-1/2 rounded-xl px-3 py-2 shadow-2xl sm:block">
                  <div className="flex items-center justify-between text-[11px] text-slate-300">
                    <span className="font-semibold text-slate-200">
                      {t.ibf.timelineTitle}
                    </span>
                    {activeDay && (
                      <span
                        className={`rounded px-2 py-0.5 font-semibold ${
                          activeDay.mode === "activate"
                            ? "bg-rose-500/25 text-rose-200"
                            : "bg-sky-500/20 text-cyan-200"
                        }`}
                      >
                        {activeDay.mode === "activate"
                          ? t.ibf.modeActivate
                          : t.ibf.modeReadiness}{" "}
                        · {activeDay.precipitation_sum_mm} mm
                      </span>
                    )}
                  </div>
                  <div className="mt-2 grid grid-cols-7 gap-1.5">
                    {dailyForecast.map((day, idx) => {
                      const isSelected = idx === selectedForecastIndex;
                      const isActivate = day.mode === "activate";
                      const isWatchRain =
                        !isActivate && day.precipitation_sum_mm >= 10;
                      return (
                        <button
                          key={day.date}
                          type="button"
                          onClick={() => setSelectedForecastIndex(idx)}
                          className={`rounded-lg border px-2 py-1.5 text-center transition ${
                            isSelected
                              ? "border-[var(--accent-cyan-bright)] bg-sky-500/30 text-white ring-1 ring-[var(--accent-cyan)]"
                              : isActivate
                              ? "border-rose-400/70 bg-rose-600/35 text-rose-100 hover:bg-rose-600/45"
                              : isWatchRain
                              ? "border-amber-400/50 bg-amber-500/15 text-amber-100 hover:bg-amber-500/25"
                              : "border-slate-700/60 bg-slate-900/60 text-slate-200 hover:bg-slate-800/80"
                          }`}
                        >
                          <div className="text-[11px] font-medium opacity-85">
                            {day.month_en}
                          </div>
                          <div className="font-mono text-sm font-bold tabular-nums leading-tight">
                            {day.day_num}
                          </div>
                          <div className="text-[11px]">
                            {lang === "zh" ? day.weekday_zh : day.weekday_en}
                          </div>
                          <div className="mt-0.5 font-mono text-[11px] tabular-nums">
                            {day.precipitation_sum_mm}mm
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          )}

          {/* ==================== MODULE: VISRISK EXPLORER ==================== */}
          {activeModule === "visrisk" && isGov && (
            <>
              <aside className="hud-glass hud-scroll pointer-events-auto flex max-h-[54vh] flex-col gap-3.5 overflow-y-auto p-4 md:absolute md:bottom-3 md:left-3 md:top-3 md:z-20 md:max-h-none md:w-[374px] md:rounded-xl md:shadow-2xl">
                <div className="border-b border-slate-700/60 pb-3">
                  <h1 className="font-serif text-2xl font-semibold tracking-tight text-white">
                    {t.visrisk.titlePrefix} {cityName}
                  </h1>
                  <div className="mt-2 flex flex-wrap gap-2.5 text-[11px] text-slate-300">
                    {RISK_TIER_META.map((tier) => (
                      <span key={tier.key} className="flex items-center gap-1">
                        <span
                          className="h-2.5 w-2.5 rounded-full"
                          style={{ backgroundColor: tier.color }}
                        />
                        <span>{t.riskTiers[tier.key]}</span>
                      </span>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300">
                    {t.visrisk.returnPeriodLabel}
                  </label>
                  <div className="mt-1.5 grid grid-cols-3 gap-2">
                    {returnPeriods.map((rp) => {
                      const active = rp.period_years === returnPeriodYears;
                      return (
                        <button
                          key={rp.period_years}
                          type="button"
                          onClick={() => setReturnPeriodYears(rp.period_years)}
                          className={`rounded-lg px-2 py-2 text-xs font-semibold tabular-nums transition ${
                            active
                              ? "bg-sky-500/25 text-cyan-200 ring-1 ring-[var(--accent-cyan)]"
                              : "bg-slate-900/80 text-slate-300 hover:bg-slate-800"
                          }`}
                        >
                          {rp.period_years} {t.visrisk.yearsSuffix}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="rounded-xl bg-slate-950/55 p-3">
                  <div className="text-xs font-semibold text-slate-200">
                    {t.visrisk.chartTitle}
                  </div>
                  <div className="mt-3 space-y-2.5">
                    {[...returnPeriods]
                      .sort((a, b) => b.period_years - a.period_years)
                      .map((rp) => {
                        const pct = Math.round(
                          (rp.exposed_households / maxImpactHouseholds) * 100
                        );
                        const isSelected = rp.period_years === returnPeriodYears;
                        return (
                          <div key={rp.period_years} className="space-y-1">
                            <div className="flex items-center justify-between text-xs">
                              <span
                                className={
                                  isSelected
                                    ? "font-semibold text-[var(--accent-cyan-bright)]"
                                    : "text-slate-300"
                                }
                              >
                                {rp.period_years} {t.visrisk.yearsSuffix}
                              </span>
                              <span className="font-mono font-semibold tabular-nums text-white">
                                {rp.exposed_households.toLocaleString()}
                              </span>
                            </div>
                            <div className="h-3.5 w-full rounded bg-slate-800/90 p-0.5">
                              <div
                                className="h-full rounded-sm transition-all duration-300"
                                style={{
                                  width: `${pct}%`,
                                  backgroundColor: isSelected
                                    ? "#67e8f9"
                                    : "rgba(103, 232, 249, 0.55)",
                                }}
                              />
                            </div>
                          </div>
                        );
                      })}
                  </div>
                  <div className="mt-2 flex items-center justify-between border-t border-slate-800 pt-1.5 font-mono text-[11px] text-slate-400 tabular-nums">
                    <span>0</span>
                    <span>
                      {Math.round(maxImpactHouseholds / 2).toLocaleString()}
                    </span>
                    <span>
                      {maxImpactHouseholds.toLocaleString()}{" "}
                      {t.ibf.riskTierUnit}
                    </span>
                  </div>
                </div>

                {activeStory && (
                  <div className="rounded-xl bg-sky-950/50 p-3">
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--accent-cyan)]">
                      {t.visrisk.storyTitle} · {storyStepIndex + 1}/
                      {storySteps.length}
                    </div>
                    <div className="mt-1 text-sm font-semibold text-white">
                      {lang === "zh"
                        ? activeStory.title_zh
                        : activeStory.title_en}
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-slate-200">
                      {lang === "zh"
                        ? activeStory.narrative_zh
                        : activeStory.narrative_en}
                    </p>
                  </div>
                )}

                <div className="rounded-lg bg-slate-950/40 px-2.5 py-1.5 text-[11px] text-slate-400">
                  {t.ibf.baselineBadge}
                </div>

                {storySteps.length > 0 && (
                  <div className="mt-auto flex items-center justify-between border-t border-slate-700/60 pt-3">
                    <button
                      type="button"
                      onClick={() =>
                        setStoryStepIndex((i) =>
                          i === 0 ? storySteps.length - 1 : i - 1
                        )
                      }
                      className="flex h-8 w-8 items-center justify-center rounded-full border border-slate-600 text-slate-200 hover:bg-slate-800"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                    <div className="flex items-center gap-1.5">
                      {storySteps.map((s, idx) => (
                        <button
                          key={s.step}
                          type="button"
                          onClick={() => setStoryStepIndex(idx)}
                          className={`flex h-7 w-7 items-center justify-center rounded-full border font-mono text-xs font-semibold tabular-nums transition ${
                            idx === storyStepIndex
                              ? "border-white bg-white text-slate-950"
                              : "border-slate-600 text-slate-300 hover:bg-slate-800"
                          }`}
                        >
                          {s.step}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setStoryStepIndex((i) => (i + 1) % storySteps.length)
                      }
                      className="flex h-8 w-8 items-center justify-center rounded-full border border-slate-600 text-slate-200 hover:bg-slate-800"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>
                )}
              </aside>

              <div className="pointer-events-auto absolute right-3 top-[116px] z-20 hidden w-[224px] flex-col gap-2.5 sm:flex">
                <div className="hud-glass rounded-xl p-3 text-xs shadow-xl">
                  <div className="flex items-center justify-between font-semibold text-slate-200">
                    <span>{t.visrisk.opacityTitle}</span>
                    <span className="font-mono text-[var(--accent-cyan)] tabular-nums">
                      {riskOpacity.toFixed(2)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={riskOpacity}
                    onChange={(e) => setRiskOpacity(Number(e.target.value))}
                    className="mt-2 w-full accent-[#56b4d3]"
                  />
                  <div className="mt-1 flex justify-between font-mono text-[11px] text-slate-400">
                    <span>0</span>
                    <span>0.5</span>
                    <span>1</span>
                  </div>
                </div>

                <div className="hud-glass rounded-xl p-3 text-xs shadow-xl">
                  <div className="font-semibold tracking-wide text-slate-200">
                    {t.ibf.legendFloodDepth}
                  </div>
                  <div className="mt-2 grid grid-cols-3 overflow-hidden rounded-md text-center text-[11px] font-semibold">
                    <div className="bg-[var(--risk-high)] py-1 text-white">
                      {t.ibf.depthHigh}
                    </div>
                    <div className="bg-[var(--risk-medium)] py-1 text-slate-950">
                      {t.ibf.depthMed}
                    </div>
                    <div className="bg-[var(--risk-very-low)] py-1 text-white">
                      {t.ibf.depthLow}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setFocusZoneId(null);
                      setResetViewSignal((n) => n + 1);
                    }}
                    className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-600 bg-slate-800/80 py-1.5 text-[11px] font-medium text-slate-200 hover:bg-slate-700"
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>{t.visrisk.resetView}</span>
                  </button>
                </div>
              </div>
            </>
          )}

          {/* ==================== MODULE: SETTINGS OVERLAY (Governance Only) ==================== */}
          {activeModule === "settings" && isGov && (
            <div className="hud-scroll absolute inset-0 z-40 overflow-y-auto bg-[#091423]/95 p-4 backdrop-blur-md md:p-6">
              <div className="mx-auto grid max-w-5xl items-start gap-5 lg:grid-cols-2">
                <section className="hud-glass rounded-2xl p-5 shadow-2xl">
                  <div className="flex items-center gap-2">
                    <Bot className="h-5 w-5 text-[var(--accent-cyan)]" />
                    <h2 className="text-base font-semibold text-white">
                      {t.settings.aiTitle}
                    </h2>
                  </div>
                  <p className="mt-1 text-xs text-slate-400">
                    {t.settings.aiDesc}
                  </p>

                  {aiSettings && (
                    <form onSubmit={handleSaveAi} className="mt-4 space-y-4">
                      <div>
                        <label className="block text-xs font-medium text-slate-300">
                          {t.settings.providerLabel}
                        </label>
                        <div className="mt-2 flex flex-wrap gap-2">
                          {Object.entries(aiSettings.presets).map(
                            ([key, preset]) => (
                              <button
                                key={key}
                                type="button"
                                onClick={() => handlePresetClick(key)}
                                className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                                  aiForm.provider === key
                                    ? "border-[var(--accent-cyan)] bg-[var(--accent-cyan)] font-semibold text-slate-950"
                                    : "border-slate-700 bg-slate-900/80 text-slate-200 hover:border-slate-500 hover:bg-slate-800"
                                }`}
                              >
                                {preset.label}
                              </button>
                            )
                          )}
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-300">
                          {t.settings.baseUrlLabel}
                        </label>
                        <input
                          type="text"
                          value={aiForm.base_url}
                          onChange={(e) =>
                            setAiForm((p) => ({
                              ...p,
                              base_url: e.target.value,
                            }))
                          }
                          disabled={aiForm.provider === "rule-only"}
                          className="mt-1 w-full rounded-lg border border-slate-700 bg-[var(--surface-input)] px-3 py-2 font-mono text-base text-white disabled:opacity-50 md:text-xs"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-300">
                          {t.settings.modelLabel}
                        </label>
                        <input
                          type="text"
                          value={aiForm.model}
                          onChange={(e) =>
                            setAiForm((p) => ({
                              ...p,
                              model: e.target.value,
                            }))
                          }
                          disabled={aiForm.provider === "rule-only"}
                          className="mt-1 w-full rounded-lg border border-slate-700 bg-[var(--surface-input)] px-3 py-2 font-mono text-base text-white disabled:opacity-50 md:text-xs"
                        />
                      </div>

                      <div>
                        <div className="flex items-center justify-between">
                          <label className="block text-xs font-medium text-slate-300">
                            {t.settings.apiKeyLabel}
                          </label>
                          <span
                            className={`text-[11px] font-medium ${
                              aiSettings.api_key_configured
                                ? "text-emerald-300"
                                : "text-amber-300"
                            }`}
                          >
                            {aiSettings.api_key_configured
                              ? `${t.settings.apiKeyConfigured}: ${aiSettings.api_key_masked}`
                              : t.settings.apiKeyNotSet}
                          </span>
                        </div>
                        <input
                          type="password"
                          value={aiForm.api_key}
                          onChange={(e) =>
                            setAiForm((p) => ({
                              ...p,
                              api_key: e.target.value,
                            }))
                          }
                          placeholder={t.settings.apiKeyPlaceholder}
                          disabled={aiForm.provider === "rule-only"}
                          className="mt-1 w-full rounded-lg border border-slate-700 bg-[var(--surface-input)] px-3 py-2 font-mono text-base text-white placeholder:text-slate-400 disabled:opacity-50 md:text-xs"
                        />
                      </div>

                      <label className="flex items-center gap-2 text-xs text-slate-300">
                        <input
                          type="checkbox"
                          checked={aiForm.supports_vision}
                          onChange={(e) =>
                            setAiForm((p) => ({
                              ...p,
                              supports_vision: e.target.checked,
                            }))
                          }
                          disabled={aiForm.provider === "rule-only"}
                          className="h-4 w-4 accent-[#56b4d3]"
                        />
                        <span>{t.settings.visionLabel}</span>
                      </label>

                      <div className="flex flex-wrap gap-3 pt-1">
                        <button
                          type="submit"
                          disabled={savingAi}
                          className="rounded-lg bg-[var(--accent-cyan)] px-4 py-2 text-xs font-semibold text-slate-950 hover:brightness-110 disabled:opacity-60"
                        >
                          {savingAi
                            ? t.settings.saving
                            : t.settings.saveAiBtn}
                        </button>
                        <button
                          type="button"
                          disabled={testingAi}
                          onClick={handleTestAi}
                          className="rounded-lg border border-[var(--accent-cyan)] px-4 py-2 text-xs font-semibold text-cyan-200 hover:bg-sky-500/15 disabled:opacity-60"
                        >
                          {testingAi
                            ? t.settings.testing
                            : t.settings.testAiBtn}
                        </button>
                      </div>

                      {aiTestResult && (
                        <div
                          className={`rounded-xl border px-3.5 py-2.5 text-xs ${
                            aiTestResult.ok
                              ? "border-emerald-500/40 bg-emerald-950/50 text-emerald-200"
                              : "border-rose-500/40 bg-rose-950/50 text-rose-200"
                          }`}
                        >
                          <div className="font-semibold">
                            {aiTestResult.ok ? "OK" : "Failed"}
                            {aiTestResult.latency_ms !== null
                              ? ` (${aiTestResult.latency_ms} ms)`
                              : ""}
                          </div>
                          <div className="mt-0.5 break-all">
                            {aiTestResult.message}
                          </div>
                        </div>
                      )}
                    </form>
                  )}
                </section>

                <div className="space-y-5">
                  <section className="hud-glass rounded-2xl p-5 shadow-2xl">
                    <h2 className="text-base font-semibold text-white">
                      {t.settings.languageTitle}
                    </h2>
                    <p className="mt-1 text-xs text-slate-400">
                      {t.settings.languageDesc}
                    </p>
                    <div className="mt-3 flex gap-3">
                      <button
                        type="button"
                        onClick={() => setLang("en")}
                        className={`flex-1 rounded-xl border px-4 py-2 text-sm font-medium transition ${
                          lang === "en"
                            ? "border-[var(--accent-cyan)] bg-sky-500/20 text-cyan-200"
                            : "border-slate-700 bg-slate-900/70 text-slate-300 hover:bg-slate-800"
                        }`}
                      >
                        English (Default)
                      </button>
                      <button
                        type="button"
                        onClick={() => setLang("zh")}
                        className={`flex-1 rounded-xl border px-4 py-2 text-sm font-medium transition ${
                          lang === "zh"
                            ? "border-[var(--accent-cyan)] bg-sky-500/20 text-cyan-200"
                            : "border-slate-700 bg-slate-900/70 text-slate-300 hover:bg-slate-800"
                        }`}
                      >
                        简体中文 (Chinese)
                      </button>
                    </div>
                  </section>

                  <section className="hud-glass rounded-2xl p-5 shadow-2xl">
                    <h2 className="text-base font-semibold text-white">
                      {t.settings.cityTitle}
                    </h2>
                    <p className="mt-1 text-xs text-slate-400">
                      {t.settings.cityDesc}
                    </p>

                    <dl className="mt-4 grid grid-cols-2 gap-3 text-xs">
                      <div className="rounded-xl bg-slate-900/80 p-3">
                        <dt className="text-slate-400">{t.settings.cityId}</dt>
                        <dd className="mt-1 font-mono font-semibold text-white">
                          {cityConfig.profile.id} ({cityName})
                        </dd>
                      </div>
                      <div className="rounded-xl bg-slate-900/80 p-3">
                        <dt className="text-slate-400">
                          {t.settings.timezone}
                        </dt>
                        <dd className="mt-1 font-mono font-semibold text-white">
                          {cityConfig.profile.timezone}
                        </dd>
                      </div>
                      <div className="rounded-xl bg-slate-900/80 p-3">
                        <dt className="text-slate-400">
                          {t.settings.riskZonesCount}
                        </dt>
                        <dd className="mt-1 font-mono font-semibold text-white tabular-nums">
                          {cityConfig.risk_zones.features.length}
                        </dd>
                      </div>
                      <div className="rounded-xl bg-slate-900/80 p-3">
                        <dt className="text-slate-400">
                          {t.settings.geeStatus}
                        </dt>
                        <dd className="mt-1 font-medium text-slate-300">
                          {cityConfig.gee_enabled
                            ? "Enabled"
                            : t.settings.geeDisabled}
                        </dd>
                      </div>
                    </dl>

                    <div className="mt-4 rounded-xl bg-slate-900/75 p-3">
                      <div className="text-xs font-semibold text-slate-200">
                        {t.citizen.hotlinesTitle}
                      </div>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {cityConfig.profile.emergency_hotlines.map((h) => (
                          <span
                            key={h.number}
                            className="rounded-lg bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-200"
                          >
                            {lang === "zh" ? h.label_zh : h.label_en}:{" "}
                            <strong className="font-mono text-cyan-200">
                              {h.number}
                            </strong>
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="mt-4 flex items-center justify-between border-t border-slate-700/60 pt-4">
                      <span className="text-xs font-semibold text-slate-200">
                        {t.settings.demoToolsTitle}
                      </span>
                      <button
                        type="button"
                        disabled={resettingDemo}
                        onClick={handleResetDemo}
                        className="flex items-center gap-2 rounded-xl border border-slate-600 bg-slate-800 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-700 disabled:opacity-60"
                      >
                        <RefreshCw
                          className={`h-3.5 w-3.5 ${
                            resettingDemo ? "animate-spin" : ""
                          }`}
                        />
                        <span>
                          {resettingDemo
                            ? t.settings.resetting
                            : t.settings.resetDemoBtn}
                        </span>
                      </button>
                    </div>
                  </section>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Right-Edge Vertical Module Rail (White BIPAD Rail in Light Mode / Dark in IbF) */}
        <aside
          className={`z-30 flex shrink-0 items-center justify-around px-1 py-1.5 md:w-[68px] md:flex-col md:justify-between md:py-3 ${
            isLightPortal
              ? "border-t border-slate-200 bg-white text-slate-600 md:border-l md:border-t-0"
              : "border-t border-[var(--border-subtle)] bg-[var(--surface-rail)] text-slate-400 md:border-l md:border-t-0"
          }`}
        >
          <div className="flex w-full items-center justify-around gap-1.5 md:flex-col">
            {railItems.map((item) => {
              const Icon = item.icon;
              const active = activeModule === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => handleSwitchModule(item.key)}
                  className={`relative flex w-full max-w-[74px] flex-col items-center justify-center gap-1 rounded-xl px-1.5 py-2 text-[11px] font-semibold transition md:max-w-none ${
                    active
                      ? isLightPortal
                        ? railActiveCls
                        : "bg-[var(--accent-cyan)]/20 text-[var(--accent-cyan-bright)] ring-1 ring-[var(--accent-cyan)]/50"
                      : isLightPortal
                      ? "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                      : "text-slate-400 hover:bg-slate-800/70 hover:text-slate-100"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  <span className="truncate">{item.label}</span>
                  {"badge" in item && item.badge > 0 && (
                    <span
                      className={`absolute right-1.5 top-1 rounded-full px-1.5 py-0 text-[11px] font-bold tabular-nums ${
                        active && isLightPortal
                          ? "bg-white text-slate-900"
                          : isGov
                          ? "bg-[#c82333] text-white"
                          : "bg-amber-400 text-slate-950"
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setActiveTier(null)}
            className={`hidden w-full flex-col items-center justify-center gap-1 rounded-xl px-1.5 py-2 text-[11px] font-medium transition md:flex ${
              isLightPortal
                ? "text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                : "text-slate-400 hover:bg-slate-800 hover:text-white"
            }`}
          >
            <LogOut className="h-4 w-4" />
            <span className="truncate">{t.roleGate.switchRole}</span>
          </button>
        </aside>
      </div>

      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-16 right-5 z-50 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-medium text-white shadow-2xl">
          {toast}
        </div>
      )}

      {/* Report Modal */}
      {reportOpen && (
        <CitizenReportModal
          profile={cityConfig.profile}
          coords={fallbackCoords}
          theme={isLightPortal ? "light" : "dark"}
          onRequestMapPick={() => {
            setReportOpen(false);
            setPickingMode(true);
          }}
          onUpdateCoords={(coords) => setPickedCoords(coords)}
          onClose={() => setReportOpen(false)}
          onCreated={async (created) => {
            setReportOpen(false);
            setPois((prev) => [created, ...prev]);
            setSelectedPoiId(created.id);
            setDetailOpen(true);
            const logs = await api.listAuditLogs();
            setAuditLogs(logs);
            showToast(t.reportModal.successTitle);
            handleSwitchModule("incidents");
          }}
        />
      )}
    </div>
  );
}
