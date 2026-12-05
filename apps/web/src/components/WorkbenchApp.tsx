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
  CloudOff,
  CloudRain,
  Droplets,
  Globe,
  History,
  Layers,
  List,
  LocateFixed,
  LogOut,
  MapPin,
  Megaphone,
  Moon,
  Navigation,
  PhoneCall,
  Plus,
  Radio,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Siren,
  Sliders,
  Sparkles,
  Sun,
  ThumbsUp,
  Truck,
  Upload,
  X,
  XCircle,
} from "lucide-react";
import { useI18n } from "@/i18n/context";
import {
  API_BASE_URL,
  ApiError,
  api,
  getOrCreateDeviceToken,
  resolveAssetUrl,
} from "@/lib/api";
import {
  buildCitizenDirectGuidance,
  formatFallbackReason,
  getPoiDesc,
  getPoiReporter,
  getPoiTitle,
  localizeAuditLog,
} from "@/lib/geo";
import { flushOfflineQueue, getOfflineQueue } from "@/lib/offlineQueue";
import type {
  AdvisoryAudience,
  AdvisoryDraftResponse,
  AdvisorySeverity,
  AdvisorySourceRole,
  AISettings,
  AITestResult,
  AuditLogItem,
  CityConfigResponse,
  DailyForecastItem,
  EarthImpactResponse,
  EarthLayersResponse,
  GeeSyncResponse,
  HazardPOI,
  POIStatus,
  ResidentAdvisory,
  RiskTierKey,
  WeatherResponse,
} from "@/lib/types";
import { CitizenReportModal } from "./CitizenReportModal";
import { FieldWorkOrderDock, type FieldRole } from "./FieldWorkOrderDock";
import { FloodMap } from "./FloodMap";
import { RoleGate, type UserTier } from "./RoleGate";

type ModuleKey = "incidents" | "announcements" | "ibf" | "visrisk" | "settings";
type IbFTabKey = "existing" | "exposed" | "impacted";
type WorkbenchRole = "field_verifier" | "rescue_unit" | "command_admin";

const TIER_HEX: Record<string, string> = {
  very_high: "#b91c1c",
  high: "#c2410c",
  medium: "#a16207",
  low: "#4d7c0f",
  very_low: "#1d4ed8",
};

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
  const [advisories, setAdvisories] = useState<ResidentAdvisory[]>([]);
  const [dismissedAdvisoryId, setDismissedAdvisoryId] = useState<string | null>(
    null
  );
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
  const [citizenNoticesOpen, setCitizenNoticesOpen] = useState(false);
  const [hotlinesOpen, setHotlinesOpen] = useState(false);
  const [userLocation, setUserLocation] = useState<{
    lat: number;
    lng: number;
  } | null>(null);
  const [pinningUserLocation, setPinningUserLocation] = useState(false);
  const [reopenPoiAfterPin, setReopenPoiAfterPin] = useState(false);

  // Field incoming broadcast banner dismiss & work-order dock state
  const [fieldBannerDismissedId, setFieldBannerDismissedId] = useState<
    string | null
  >(null);
  const [dockExpanded, setDockExpanded] = useState(true);

  // Governance AI Announcements studio state
  const [govZoneId, setGovZoneId] = useState<string>("");
  const [govSeverity, setGovSeverity] = useState<AdvisorySeverity>("warning");
  const [govTitleEn, setGovTitleEn] = useState("");
  const [govTitleZh, setGovTitleZh] = useState("");
  const [govMsgEn, setGovMsgEn] = useState("");
  const [govMsgZh, setGovMsgZh] = useState("");
  const [govUnitName, setGovUnitName] = useState("");
  const [govDrafting, setGovDrafting] = useState(false);
  const [govPublishing, setGovPublishing] = useState(false);
  const [govDraftMeta, setGovDraftMeta] = useState<{
    provider: string;
    model: string;
    fallback_reason: string | null;
  } | null>(null);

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
    privacy_blur_enabled: true,
  });
  const [savingAi, setSavingAi] = useState(false);
  const [testingAi, setTestingAi] = useState(false);
  const [aiTestResult, setAiTestResult] = useState<AITestResult | null>(null);
  const [resettingDemo, setResettingDemo] = useState(false);
  const [sseConnected, setSseConnected] = useState(false);
  const [offlineQueueCount, setOfflineQueueCount] = useState(0);
  const [syncingOffline, setSyncingOffline] = useState(false);
  const [earthLayers, setEarthLayers] = useState<EarthLayersResponse | null>(null);
  const [earthImpact, setEarthImpact] = useState<EarthImpactResponse | null>(null);
  const [showCommunities, setShowCommunities] = useState(false);
  const [showPopGrid, setShowPopGrid] = useState(false);
  const [selectedCommunityId, setSelectedCommunityId] = useState<string | null>(null);
  const [geofenceZoneId, setGeofenceZoneId] = useState("");
  const [geeSyncing, setGeeSyncing] = useState(false);
  const [geeReport, setGeeReport] = useState<GeeSyncResponse | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 4000);
  }, []);

  const loadAll = useCallback(async () => {
    try {
      setLoadError(null);
      const deviceToken = getOrCreateDeviceToken();
      const [cfg, allPois, logs, aiCfg, advList] = await Promise.all([
        api.getCityConfig(),
        api.listPois("workbench", deviceToken || undefined),
        api.listAuditLogs(),
        api.getAiSettings(),
        api.listAdvisories().catch(() => [] as ResidentAdvisory[]),
      ]);
      setCityConfig(cfg);
      setPois(allPois);
      setAuditLogs(logs);
      setAdvisories(advList);
      setAiSettings(aiCfg);
      api.getEarthLayers().then(setEarthLayers).catch(() => {});
      setAiForm({
        provider: aiCfg.provider,
        base_url: aiCfg.base_url,
        model: aiCfg.model,
        api_key: "",
        supports_vision: aiCfg.supports_vision,
        privacy_blur_enabled: aiCfg.privacy_blur_enabled ?? true,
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

  const handleSyncOfflineQueue = useCallback(async () => {
    setSyncingOffline(true);
    try {
      const res = await flushOfflineQueue(api.createPoi);
      setOfflineQueueCount(res.remaining);
      if (res.flushed > 0) {
        await loadAll();
        showToast(`${t.v02.offlineFlushedToast} (${res.flushed})`);
      }
    } finally {
      setSyncingOffline(false);
    }
  }, [loadAll, showToast, t.v02.offlineFlushedToast]);

  useEffect(() => {
    setOfflineQueueCount(getOfflineQueue().length);
    const onOnline = () => {
      if (getOfflineQueue().length > 0) {
        void handleSyncOfflineQueue();
      }
    };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [handleSyncOfflineQueue]);

  useEffect(() => {
    if (typeof window === "undefined" || typeof EventSource === "undefined") {
      return;
    }
    let timerId: number | null = null;
    const es = new EventSource(`${API_BASE_URL}/api/events`);
    es.onopen = () => setSseConnected(true);
    es.onerror = () => setSseConnected(false);

    const scheduleRefresh = () => {
      if (timerId !== null) window.clearTimeout(timerId);
      timerId = window.setTimeout(() => {
        void loadAll();
      }, 350);
    };

    const eventTypes = [
      "poi_created",
      "poi_clustered",
      "poi_voted",
      "poi_updated",
      "sos_alert",
      "advisory_created",
      "demo_reset",
      "earth_updated",
    ];
    for (const evtName of eventTypes) {
      es.addEventListener(evtName, scheduleRefresh);
    }

    return () => {
      if (timerId !== null) window.clearTimeout(timerId);
      es.close();
    };
  }, [loadAll]);

  const poiSignature = useMemo(
    () => pois.map((p) => `${p.id}:${p.status}`).join("|"),
    [pois]
  );
  const rainMmNow = weather?.rain_mm ?? weather?.current_precipitation_mm ?? 0;
  const activeForecastDay =
    (weather?.daily_next_7d || [])[selectedForecastIndex] ?? null;
  const effectiveEarthRainMm =
    activeModule === "ibf" && activeForecastDay
      ? activeForecastDay.precipitation_sum_mm
      : rainMmNow;

  useEffect(() => {
    let cancelled = false;
    api
      .getEarthImpact(returnPeriodYears, Math.round(effectiveEarthRainMm * 10) / 10)
      .then((res) => {
        if (!cancelled) setEarthImpact(res);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [returnPeriodYears, effectiveEarthRainMm, poiSignature, earthLayers]);

  useEffect(() => {
    if (activeModule === "ibf" || activeModule === "visrisk") {
      setShowCommunities(true);
    }
  }, [activeModule]);

  const selectedCommunity = useMemo(
    () =>
      earthImpact?.communities.find((c) => c.community_id === selectedCommunityId) ??
      null,
    [earthImpact, selectedCommunityId]
  );

  const handleImportCommunities = async (file: File | null) => {
    if (!file) return;
    try {
      const text = await file.text();
      await api.importCommunities(text);
      showToast(t.v021.importedToast);
      setShowCommunities(true);
    } catch (err) {
      showToast(
        `${t.v021.importFailedToast}: ${err instanceof Error ? err.message : ""}`
      );
    }
  };

  const handleResetCommunities = async () => {
    try {
      await api.resetCommunities();
      showToast(t.v021.resetToast);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Reset failed");
    }
  };

  const handleGeeSync = async () => {
    setGeeSyncing(true);
    try {
      const rep = await api.runGeeSync();
      setGeeReport(rep);
      showToast(t.v021.geeSyncedToast);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Sync failed");
    } finally {
      setGeeSyncing(false);
    }
  };

  const handleSelectTier = useCallback((tier: UserTier) => {
    setActiveTier(tier);
    setActiveModule("incidents");
    setBasemapTheme("light");
    setFocusZoneId(null);
    setDetailOpen(false);
    setCitizenListOpen(false);
    setHotlinesOpen(false);
    setCitizenNoticesOpen(false);
    setDockExpanded(true);
    setSelectedCommunityId(null);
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
    setSelectedCommunityId(null);
    if (mod === "ibf" || mod === "visrisk") {
      setDetailOpen(false);
    } else if (mod === "incidents") {
      setFocusZoneId(null);
      setDockExpanded(true);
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
    setCitizenNoticesOpen(false);
    setHotlinesOpen(false);
    setDockExpanded(false);
  }, []);

  const tierExposureCounts = useMemo(() => {
    const counts: Record<RiskTierKey, number> = {
      very_high: 0,
      high: 0,
      medium: 0,
      low: 0,
      very_low: 0,
    };
    if (earthImpact?.communities) {
      for (const c of earthImpact.communities) {
        if (c.risk_tier in counts) {
          counts[c.risk_tier as RiskTierKey] += c.exposed_households ?? 0;
        }
      }
      return counts;
    }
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
  }, [earthImpact, cityConfig]);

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
      const prevVote = pois.find((p) => p.id === poiId)?.user_vote ?? null;
      const deviceToken = getOrCreateDeviceToken();
      const updated = await api.corroboratePoi(
        poiId,
        action,
        deviceToken || undefined
      );
      setPois((prev) => prev.map((p) => (p.id === poiId ? updated : p)));
      const logs = await api.listAuditLogs();
      setAuditLogs(logs);
      if (updated.user_vote === null) {
        showToast(t.citizen.voteCancelled);
      } else if (prevVote && prevVote !== action) {
        showToast(
          action === "confirm"
            ? t.citizen.voteSwitchedConfirm
            : t.citizen.voteSwitchedReceded
        );
      } else {
        showToast(
          action === "confirm" ? t.citizen.confirmBtn : t.citizen.recededBtn
        );
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Action failed");
    }
  };

  const handleReviewAction = async (
    poi: HazardPOI,
    nextStatus: POIStatus,
    overrideUnit?: string,
    overrideNote?: string
  ) => {
    try {
      const wasPending = poi.status === "pending_review";
      const updated = await api.reviewPoi(poi.id, {
        status: nextStatus,
        actor_role: role,
        actor_name: t.workbench.roles[role],
        assigned_unit: overrideUnit ?? (assignedUnitInput || poi.assigned_unit),
        note: overrideNote ?? moderatorNoteInput,
        auto_broadcast: true,
        expected_version: poi.version,
        actor_zone_id:
          role !== "command_admin" && geofenceZoneId ? geofenceZoneId : undefined,
      });
      setPois((prev) => prev.map((p) => (p.id === poi.id ? updated : p)));
      setModeratorNoteInput("");
      const [logs, advs] = await Promise.all([
        api.listAuditLogs(),
        wasPending && nextStatus === "verified"
          ? api.listAdvisories()
          : Promise.resolve(advisories),
      ]);
      setAuditLogs(logs);
      if (wasPending && nextStatus === "verified") {
        setAdvisories(advs);
        showToast(t.fieldDock.autoBroadcastToast);
      } else if (poi.status === "responding" && nextStatus === "verified") {
        showToast(`${t.v021.releasedToPoolToast}: ${poi.title}`);
      } else {
        showToast(`${t.status[nextStatus]}: ${poi.title}`);
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        showToast(t.v02.conflict409Toast);
        await loadAll();
        return;
      }
      if (err instanceof ApiError && err.status === 403) {
        showToast(t.v021.geofenceBlocked);
        return;
      }
      showToast(err instanceof Error ? err.message : "Update failed");
    }
  };

  const handleDraftAdvisory = async (payload: {
    zone_id: string | null;
    severity: AdvisorySeverity;
    source_role: AdvisorySourceRole;
    audience: AdvisoryAudience;
  }): Promise<AdvisoryDraftResponse> => {
    return api.draftAdvisory(payload);
  };

  const handleCreateAdvisory = async (payload: {
    zone_id: string | null;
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
  }) => {
    try {
      const created = await api.createAdvisory(payload);
      setAdvisories((prev) => [created, ...prev]);
      const logs = await api.listAuditLogs();
      setAuditLogs(logs);
      showToast(
        payload.source_role === "governance"
          ? t.govAnnouncements.publishedToast
          : t.fieldDock.advisorySent
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Advisory publish failed");
    }
  };

  const handleLocateCitizen = () => {
    if (typeof navigator !== "undefined" && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const coords = {
            lat: Number(pos.coords.latitude.toFixed(6)),
            lng: Number(pos.coords.longitude.toFixed(6)),
          };
          setUserLocation(coords);
          setPinningUserLocation(false);
          showToast(t.citizen.locationSetToast);
        },
        () => {
          showToast(t.v021.gpsFallbackUsedLocation);
          setPinningUserLocation(true);
        },
        { enableHighAccuracy: false, timeout: 4000 }
      );
    } else {
      showToast(t.v021.gpsFallbackUsedLocation);
      setToast(null);
      setPinningUserLocation(true);
    }
  };

  const handleGovAiDraft = async () => {
    setGovDrafting(true);
    try {
      const draft = await api.draftAdvisory({
        zone_id: govZoneId || null,
        severity: govSeverity,
        source_role: "governance",
        audience: "all",
      });
      setGovTitleEn(draft.title_en);
      setGovTitleZh(draft.title_zh);
      setGovMsgEn(draft.message_en);
      setGovMsgZh(draft.message_zh);
      setGovDraftMeta({
        provider: draft.provider,
        model: draft.model,
        fallback_reason: draft.fallback_reason,
      });
    } catch (err) {
      showToast(err instanceof Error ? err.message : "AI draft failed");
    } finally {
      setGovDrafting(false);
    }
  };

  const handlePublishGovAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!govTitleEn.trim() && !govTitleZh.trim()) return;
    if (!govMsgEn.trim() && !govMsgZh.trim()) return;
    setGovPublishing(true);
    try {
      await handleCreateAdvisory({
        zone_id: govZoneId || null,
        severity: govSeverity,
        title_en: (govTitleEn || govTitleZh).trim(),
        title_zh: (govTitleZh || govTitleEn).trim(),
        message_en: (govMsgEn || govMsgZh).trim(),
        message_zh: (govMsgZh || govMsgEn).trim(),
        source_role: "governance",
        audience: "all",
        issued_by_unit: govUnitName.trim() || t.v021.defaultGovUnit,
      });
      setGovTitleEn("");
      setGovTitleZh("");
      setGovMsgEn("");
      setGovMsgZh("");
      setGovDraftMeta(null);
    } finally {
      setGovPublishing(false);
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
        privacy_blur_enabled: aiForm.privacy_blur_enabled,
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

  const activeCitizenPoisCount = visiblePois.filter((p) => p.status !== "resolved").length;
  const citizenReturnPeriods = earthImpact?.by_return_period?.map((rp) => ({
    period_years: rp.period_years,
    exposed_households: rp.exposed_households,
  }));
  const returnPeriods = citizenReturnPeriods?.length
    ? citizenReturnPeriods
    : (ibf?.return_period_impacts || []);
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
            isCitizen
            selectedPoiId={selectedPoi?.id ?? null}
            onSelectPoi={handleSelectPoi}
            basemapTheme="light"
            showRiskZones={showRiskZones}
            riskOpacity={riskOpacity}
            focusZoneId={focusZoneId}
            resetViewSignal={resetViewSignal}
            pickingMode={pickingMode || pinningUserLocation}
            pickedCoords={pickedCoords}
            userLocation={userLocation}
            onPickCoords={(coords) => {
              if (pinningUserLocation) {
                setUserLocation(coords);
                setPinningUserLocation(false);
                showToast(t.citizen.locationSetToast);
                if (reopenPoiAfterPin) {
                  setReopenPoiAfterPin(false);
                  setDetailOpen(true);
                }
                return;
              }
              setPickedCoords(coords);
              setPickingMode(false);
              setReportOpen(true);
            }}
          />

          {/* Floating Minimal Civic Top Pill */}
          <div className="pointer-events-none absolute left-3 right-14 top-3 z-20 flex flex-wrap items-center justify-between gap-1.5 sm:flex-nowrap sm:gap-2">
            <div className="pointer-events-auto flex shrink-0 items-center gap-2 rounded-2xl border border-slate-200 bg-white/95 px-2.5 py-1.5 shadow-md backdrop-blur-xs">
              <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-[#0369a1] text-white sm:h-7 sm:w-7">
                <Droplets className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
              </div>
              <span className="whitespace-nowrap text-xs font-bold text-slate-900 sm:text-sm">
                {cityName} · {t.citizen.titleSuffix}
              </span>
              <span className="hidden items-center gap-1 whitespace-nowrap rounded-full bg-sky-50 px-2 py-0.5 text-xs font-semibold text-[#0369a1] ring-1 ring-sky-200 tabular-nums md:flex">
                <CloudRain className="h-3.5 w-3.5" />
                {!weather
                  ? t.weather.loading
                  : weather.offline_fallback
                  ? t.weather.offline
                  : `${weather.current_precipitation_mm} mm/h`}
              </span>
            </div>

            <div className="pointer-events-auto flex shrink-0 flex-nowrap items-center gap-1.5">
              <button
                type="button"
                aria-label={t.citizen.locateMeBtn}
                title={t.citizen.locateMeBtn}
                onClick={handleLocateCitizen}
                className={`flex shrink-0 items-center gap-1 whitespace-nowrap rounded-xl border px-2 py-1.5 text-xs font-semibold shadow-sm sm:px-2.5 ${
                  userLocation
                    ? "border-[#15803d] bg-[#15803d] text-white"
                    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                }`}
              >
                <LocateFixed className="h-3.5 w-3.5" />
                <span className="hidden lg:inline">{t.citizen.locateMeBtn}</span>
              </button>

              <button
                type="button"
                aria-label={t.ibf.riskLayerToggle}
                title={t.ibf.riskLayerToggle}
                aria-pressed={showRiskZones}
                onClick={() => setShowRiskZones((v) => !v)}
                className={`flex shrink-0 items-center gap-1 whitespace-nowrap rounded-xl border px-2 py-1.5 text-xs font-semibold shadow-sm sm:px-2.5 ${
                  showRiskZones
                    ? "border-sky-300 bg-sky-50 text-[#0369a1]"
                    : "border-slate-200 bg-white text-slate-700"
                }`}
              >
                <Layers className="h-3.5 w-3.5" />
                <span className="hidden lg:inline">{t.ibf.riskLayerToggle}</span>
              </button>

              {offlineQueueCount > 0 && (
                <button
                  type="button"
                  onClick={() => void handleSyncOfflineQueue()}
                  disabled={syncingOffline}
                  className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded-xl border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-bold text-[#92400e] shadow-sm hover:bg-amber-100"
                >
                  <CloudOff className="h-3.5 w-3.5" />
                  <span>
                    {syncingOffline
                      ? t.v02.offlineSyncing
                      : `${t.v02.offlineQueueBtn} (${offlineQueueCount})`}
                  </span>
                </button>
              )}

              <span
                title={t.v021.liveSyncTooltip}
                className={`hidden shrink-0 items-center gap-1 whitespace-nowrap rounded-xl px-2 py-1.5 text-[11px] font-semibold xl:flex ${
                  sseConnected
                    ? "bg-emerald-50/90 text-emerald-900"
                    : "bg-white/90 text-slate-600"
                }`}
              >
                <Radio
                  className={`h-3 w-3 ${
                    sseConnected ? "text-emerald-700" : "text-slate-400"
                  }`}
                />
                <span>
                  {sseConnected ? t.v02.liveSyncOn : t.v02.liveSyncReconnecting}
                </span>
              </span>

              <button
                type="button"
                onClick={() => setLang(lang === "en" ? "zh" : "en")}
                className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded-xl border border-slate-200 bg-white px-2 py-1.5 text-xs font-semibold text-slate-800 shadow-sm hover:bg-slate-50 sm:px-2.5"
              >
                <Globe className="h-3.5 w-3.5 text-[#0369a1]" />
                <span>{lang === "en" ? "EN / 中文" : "中文 / EN"}</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTier(null)}
                className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded-xl border border-slate-200 bg-white px-2 py-1.5 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50 sm:px-2.5"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>{t.roleGate.switchRole}</span>
              </button>
            </div>
          </div>

          {/* Picking / User Location Banner */}
          {(pickingMode || pinningUserLocation) && (
            <div className="absolute left-3 right-14 top-[104px] z-30 flex items-center justify-between gap-3 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white shadow-xl sm:left-1/2 sm:right-auto sm:top-[68px] sm:-translate-x-1/2 sm:px-4">
              <span>
                {pinningUserLocation
                  ? t.citizen.pinLocationHint
                  : t.citizen.pickingHint}
              </span>
              <button
                type="button"
                onClick={() => {
                  if (pinningUserLocation) {
                    setPinningUserLocation(false);
                  } else {
                    setPickingMode(false);
                    setReportOpen(true);
                  }
                }}
                className="shrink-0 rounded-md bg-white/15 px-2.5 py-1 text-xs"
              >
                {t.citizen.cancelPick}
              </button>
            </div>
          )}

          {/* Live Bilingual Announcement / Broadcast Banner for Citizens with Source Attribution */}
          {advisories.length > 0 &&
            advisories[0].id !== dismissedAdvisoryId &&
            !pickingMode &&
            !pinningUserLocation && (() => {
              const latest = advisories[0];
              const advTitle =
                lang === "zh"
                  ? latest.title_zh || latest.title
                  : latest.title_en || latest.title;
              const advMsg =
                lang === "zh"
                  ? latest.message_zh || latest.message
                  : latest.message_en || latest.message;
              const srcLabel =
                t.advisorySources[
                  latest.source_role as keyof typeof t.advisorySources
                ] || latest.issued_by_unit;
              return (
                <div className="pointer-events-auto absolute left-3 right-14 top-[104px] z-20 rounded-xl border border-amber-300 bg-white/95 px-3.5 py-2.5 shadow-lg backdrop-blur-xs sm:right-auto sm:top-[68px] sm:w-[376px]">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 flex-1 items-start gap-2">
                      <span
                        className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg ${
                          latest.severity === "evacuate"
                            ? "bg-rose-100 text-[#991b1b]"
                            : latest.source_role === "governance"
                            ? "bg-[#164e87] text-white"
                            : "bg-amber-100 text-[#92400e]"
                        }`}
                      >
                        <Megaphone className="h-3.5 w-3.5" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
                          <span
                            className={`rounded px-1.5 py-0 text-[11px] ${
                              latest.source_role === "governance"
                                ? "bg-[#164e87] text-white"
                                : latest.source_role === "rescue_unit"
                                ? "bg-[#0e7490] text-white"
                                : latest.source_role === "field_verifier"
                                ? "bg-[#0c4a6e] text-white"
                                : "bg-amber-100 text-[#92400e]"
                            }`}
                          >
                            {srcLabel}
                          </span>
                          <span className="truncate text-slate-600">
                            {latest.zone_id
                              ? lang === "zh"
                                ? latest.zone_name_zh
                                : latest.zone_name_en
                              : t.fieldDock.citywideOption}
                          </span>
                        </div>
                        <div
                          title={advTitle}
                          className="mt-0.5 truncate text-xs font-bold text-slate-900"
                        >
                          {advTitle}
                        </div>
                        <p className="mt-0.5 line-clamp-2 text-[11px] leading-relaxed text-slate-700">
                          {advMsg}
                        </p>
                        {advisories.length > 1 && (
                          <button
                            type="button"
                            onClick={() => {
                              setCitizenListOpen(false);
                              setHotlinesOpen(false);
                              setCitizenNoticesOpen(true);
                            }}
                            className="mt-1 text-[11px] font-bold text-[#0369a1] hover:underline"
                          >
                            {t.citizen.viewAllNotices} ({advisories.length}) →
                          </button>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      aria-label="Dismiss advisory"
                      onClick={() => setDismissedAdvisoryId(latest.id)}
                      className="shrink-0 rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })()}

          {/* Citizen Public Safety Card (when a POI is clicked) */}
          {selectedPoi && detailOpen && (
            <div className="pointer-events-auto absolute bottom-[84px] left-3 right-3 z-20 flex max-h-[calc(100%-156px)] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl sm:left-auto sm:right-14 sm:top-[68px] sm:bottom-[86px] sm:max-h-none sm:w-[368px]">
              <div className="flex shrink-0 items-start justify-between gap-2 border-b border-slate-100 px-4 pb-2.5 pt-3.5">
                <div className="min-w-0">
                  <span
                    className={`inline-block rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                      LIGHT_STATUS_BADGE[selectedPoi.status]
                    }`}
                  >
                    {t.status[selectedPoi.status]}
                  </span>
                  <h2 className="mt-1 text-sm font-bold text-slate-900">
                    {getPoiTitle(selectedPoi, lang)}
                  </h2>
                </div>
                <button
                  type="button"
                  aria-label={t.v021.close}
                  onClick={() => setDetailOpen(false)}
                  className="shrink-0 rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="hud-scroll flex-1 overflow-y-auto px-4 pb-4 pt-2.5">
              <p className="text-xs text-slate-600">
                {getPoiDesc(selectedPoi, lang) || "—"}
              </p>

              {selectedPoi.photo_url && (
                <img
                  src={resolveAssetUrl(selectedPoi.photo_url) ?? ""}
                  alt={getPoiTitle(selectedPoi, lang)}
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

              {(() => {
                const guidance = buildCitizenDirectGuidance(
                  selectedPoi,
                  userLocation,
                  lang
                );
                const boxCls =
                  guidance.riskTone === "danger"
                    ? "border-rose-200 bg-rose-50 text-[#991b1b]"
                    : guidance.riskTone === "caution"
                    ? "border-amber-200 bg-amber-50 text-[#92400e]"
                    : "border-emerald-200 bg-emerald-50 text-[#166534]";
                return (
                  <div className={`mt-3 rounded-xl border p-3 text-xs ${boxCls}`}>
                    <div className="flex flex-wrap items-center justify-between gap-1.5 font-bold">
                      <span className="flex items-center gap-1.5">
                        <Navigation className="h-3.5 w-3.5" />
                        <span>{t.citizen.directAiTitle}</span>
                      </span>
                      {guidance.distanceLabel ? (
                        <span className="rounded bg-white/80 px-2 py-0.5 font-mono text-[11px] font-bold text-slate-900">
                          {guidance.distanceLabel}
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setToast(null);
                            setReopenPoiAfterPin(true);
                            setDetailOpen(false);
                            setPinningUserLocation(true);
                          }}
                          className="rounded bg-white px-2 py-0.5 text-[11px] font-bold text-[#0369a1] underline"
                        >
                          {t.citizen.pinMyLocationBtn}
                        </button>
                      )}
                    </div>
                    <div className="mt-1.5 font-bold leading-relaxed text-slate-900">
                      {guidance.headline}
                    </div>
                    <p className="mt-1 leading-relaxed text-slate-800">
                      {guidance.proximityAdvice}
                    </p>
                  </div>
                );
              })()}

              {selectedPoi.verification && (
                <div className="mt-3 rounded-xl bg-sky-50 p-3 text-xs text-slate-800">
                  <div className="flex items-center gap-1.5 font-semibold text-[#0369a1]">
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>{t.citizen.aiAdviceTitle}</span>
                  </div>
                  <p className="mt-1 leading-relaxed text-slate-700">
                    {selectedPoi.status === "resolved"
                      ? t.v021.citizenResolvedAdvice
                      : selectedPoi.status === "responding"
                      ? t.v021.citizenRespondingAdvice
                      : lang === "zh"
                      ? selectedPoi.verification.recommended_action_zh
                      : selectedPoi.verification.recommended_action_en}
                  </p>
                </div>
              )}

              </div>

              <div className="shrink-0 border-t border-slate-200 bg-slate-50 px-4 py-3">
                <div className="flex gap-2">
                  <button
                    type="button"
                    aria-pressed={selectedPoi.user_vote === "confirm"}
                    onClick={() => handleCorroborate(selectedPoi.id, "confirm")}
                    className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                      selectedPoi.user_vote === "confirm"
                        ? "border-[#c82333] bg-[#c82333] text-white shadow-xs"
                        : "border-rose-200 bg-rose-50 text-[#991b1b] hover:bg-rose-100"
                    }`}
                  >
                    <ThumbsUp className="h-3.5 w-3.5" />
                    <span className="tabular-nums">
                      {t.citizen.confirmBtn} ({selectedPoi.confirm_count})
                    </span>
                  </button>
                  <button
                    type="button"
                    aria-pressed={selectedPoi.user_vote === "receded"}
                    onClick={() => handleCorroborate(selectedPoi.id, "receded")}
                    className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                      selectedPoi.user_vote === "receded"
                        ? "border-[#15803d] bg-[#15803d] text-white shadow-xs"
                        : "border-emerald-200 bg-emerald-50 text-[#166534] hover:bg-emerald-100"
                    }`}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span className="tabular-nums">
                      {t.citizen.recededBtn} ({selectedPoi.receded_count})
                    </span>
                  </button>
                </div>
                <p className="mt-1.5 text-center text-[11px] text-slate-600">
                  {t.citizen.voteHint}
                </p>
              </div>
            </div>
          )}

          {/* Expandable Active Floods List */}
          {citizenListOpen && (() => {
            const activePois = visiblePois.filter((p) => p.status !== "resolved");
            const resolvedPois = visiblePois.filter((p) => p.status === "resolved");
            return (
            <div className="hud-scroll pointer-events-auto absolute bottom-[84px] left-1/2 z-20 max-h-[calc(100%-156px)] w-[min(420px,calc(100%-24px))] -translate-x-1/2 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-3 shadow-2xl">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <span className="text-xs font-bold text-slate-900">
                  {t.citizen.verifiedListTitle} ({activeCitizenPoisCount})
                </span>
                <button
                  type="button"
                  aria-label={t.v021.close}
                  onClick={() => setCitizenListOpen(false)}
                  className="rounded p-1 text-slate-400 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="mt-2 space-y-2">
                {activePois.map((poi) => (
                  <button
                    key={poi.id}
                    type="button"
                    onClick={() => handleSelectPoi(poi)}
                    className="w-full rounded-xl border border-slate-200 p-2.5 text-left hover:bg-sky-50/60"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900">
                        {getPoiTitle(poi, lang)}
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
                {resolvedPois.length > 0 && (
                  <>
                    <div className="pt-2 text-[11px] font-bold uppercase tracking-wide text-slate-500">
                      {t.v021.clearedRecededLabel} ({resolvedPois.length})
                    </div>
                    {resolvedPois.map((poi) => (
                      <button
                        key={poi.id}
                        type="button"
                        onClick={() => handleSelectPoi(poi)}
                        className="w-full rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 text-left hover:bg-sky-50/60"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-700">
                            {getPoiTitle(poi, lang)}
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
                  </>
                )}
              </div>
            </div>
            );
          })()}

          {/* Expandable All Live Announcements & Broadcasts Drawer for Citizens */}
          {citizenNoticesOpen && (
            <div className="hud-scroll pointer-events-auto absolute bottom-[84px] left-1/2 z-20 max-h-[calc(100%-156px)] w-[min(460px,calc(100%-24px))] -translate-x-1/2 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xl">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <span className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                  <Megaphone className="h-4 w-4 text-[#0369a1]" />
                  {t.citizen.noticesTitle} ({advisories.length})
                </span>
                <button
                  type="button"
                  aria-label={t.v021.close}
                  onClick={() => setCitizenNoticesOpen(false)}
                  className="rounded p-1 text-slate-400 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="mt-2.5 space-y-2.5">
                {advisories.map((adv) => {
                  const advTitle =
                    lang === "zh"
                      ? adv.title_zh || adv.title
                      : adv.title_en || adv.title;
                  const advMsg =
                    lang === "zh"
                      ? adv.message_zh || adv.message
                      : adv.message_en || adv.message;
                  const srcLabel =
                    t.advisorySources[
                      adv.source_role as keyof typeof t.advisorySources
                    ] || adv.issued_by_unit;
                  return (
                    <div
                      key={adv.id}
                      className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span
                          className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${
                            adv.source_role === "governance"
                              ? "bg-[#164e87] text-white"
                              : adv.source_role === "rescue_unit"
                              ? "bg-[#0e7490] text-white"
                              : adv.source_role === "field_verifier"
                              ? "bg-[#0c4a6e] text-white"
                              : "bg-amber-100 text-[#92400e]"
                          }`}
                        >
                          {srcLabel}
                        </span>
                        <span className="text-[11px] text-slate-600">
                          {adv.zone_id
                            ? lang === "zh"
                              ? adv.zone_name_zh
                              : adv.zone_name_en
                            : t.fieldDock.citywideOption}{" "}
                          ·{" "}
                          {new Date(adv.created_at).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>
                      </div>
                      <h4 className="mt-1.5 font-bold text-slate-900">
                        {advTitle}
                      </h4>
                      <p className="mt-0.5 leading-relaxed text-slate-700">
                        {advMsg}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Hotlines Popover */}
          {hotlinesOpen && (
            <div className="pointer-events-auto absolute bottom-[84px] left-1/2 z-20 w-[min(360px,calc(100%-24px))] -translate-x-1/2 rounded-2xl border border-rose-200 bg-white p-4 shadow-2xl">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-xs font-bold text-rose-800">
                  <PhoneCall className="h-4 w-4 text-rose-600" />
                  {t.citizen.hotlinesTitle}
                </span>
                <button
                  type="button"
                  aria-label={t.v021.close}
                  onClick={() => setHotlinesOpen(false)}
                  className="rounded p-1 text-slate-400 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="mt-2.5 grid grid-cols-2 gap-2">
                {cityConfig.profile.emergency_hotlines.map((h) => (
                  <a
                    key={h.number}
                    href={`tel:${h.number}`}
                    className="block rounded-xl bg-rose-50 p-2.5 text-xs transition hover:bg-rose-100"
                  >
                    <div className="text-slate-600">
                      {lang === "zh" ? h.label_zh : h.label_en}
                    </div>
                    <div className="mt-0.5 font-mono text-base font-bold text-rose-700 underline-offset-2 hover:underline">
                      {h.number}
                    </div>
                  </a>
                ))}
              </div>
            </div>
          )}

          {/* Bottom-Center Civic Floating Dock */}
          <div className="pointer-events-auto absolute bottom-4 left-1/2 z-20 flex w-[calc(100%-16px)] max-w-fit -translate-x-1/2 items-center justify-between gap-1 rounded-2xl border border-slate-200 bg-white/95 p-1 shadow-xl backdrop-blur-xs sm:w-auto sm:justify-center sm:gap-2 sm:p-1.5">
            <button
              type="button"
              onClick={() => {
                setCitizenListOpen(false);
                setCitizenNoticesOpen(false);
                setHotlinesOpen(false);
                setReportOpen(true);
              }}
              className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded-xl bg-[#0369a1] px-2.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-sky-800 sm:gap-1.5 sm:px-4"
            >
              <Plus className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
              <span className="sm:hidden">{t.v021.mobileReportShort}</span>
              <span className="hidden sm:inline">{t.citizen.reportBtn}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setDetailOpen(false);
                setHotlinesOpen(false);
                setCitizenNoticesOpen(false);
                setCitizenListOpen((v) => !v);
              }}
              className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded-xl px-2 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 sm:gap-1.5 sm:px-3"
            >
              <List className="h-3.5 w-3.5 text-[#0369a1] sm:h-4 sm:w-4" />
              <span className="sm:hidden">
                {t.v021.mobileFloodsShort} ({activeCitizenPoisCount})
              </span>
              <span className="hidden sm:inline">
                {t.citizen.activeFloodsBtn} ({activeCitizenPoisCount})
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                setDetailOpen(false);
                setCitizenListOpen(false);
                setHotlinesOpen(false);
                setCitizenNoticesOpen((v) => !v);
              }}
              className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded-xl px-2 py-2 text-xs font-semibold text-[#164e87] hover:bg-blue-50 sm:gap-1.5 sm:px-3"
            >
              <Megaphone className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
              <span>
                {t.citizen.noticesBtn} ({advisories.length})
              </span>
            </button>
            <button
              type="button"
              aria-label={t.citizen.hotlinesBtn}
              title={t.citizen.hotlinesBtn}
              onClick={() => {
                setDetailOpen(false);
                setCitizenListOpen(false);
                setCitizenNoticesOpen(false);
                setHotlinesOpen((v) => !v);
              }}
              className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded-xl px-2 py-2 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 sm:gap-1.5 sm:px-3 sm:text-xs"
            >
              <PhoneCall className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
              <span className="sm:hidden">{t.v021.mobileHotlinesShort}</span>
              <span className="hidden sm:inline">{t.citizen.hotlinesBtn}</span>
            </button>
          </div>
        </div>

        {toast && (
          <div
            className={`pointer-events-none fixed z-50 max-w-[calc(100vw-24px)] whitespace-nowrap rounded-xl bg-slate-900 px-4 py-1.5 text-xs font-medium text-white shadow-lg sm:bottom-[86px] sm:left-4 sm:right-auto sm:top-auto sm:translate-x-0 ${
              detailOpen
                ? "left-1/2 top-[104px] -translate-x-1/2"
                : "bottom-[78px] left-1/2 -translate-x-1/2"
            }`}
          >
            {toast}
          </div>
        )}

        {(reportOpen || pickingMode) && (
          <CitizenReportModal
            profile={cityConfig.profile}
            coords={fallbackCoords}
            userLocation={userLocation}
            hidden={pickingMode}
            theme="light"
            onRequestMapPick={() => {
              setToast(null);
              setReportOpen(false);
              setPickingMode(true);
            }}
            onUpdateCoords={(coords) => setPickedCoords(coords)}
            onClose={() => {
              setReportOpen(false);
              setPickingMode(false);
            }}
            onCreated={async (created) => {
              setReportOpen(false);
              setPois((prev) =>
                created.clustered_into_existing
                  ? prev.some((p) => p.id === created.id)
                    ? prev.map((p) => (p.id === created.id ? created : p))
                    : [created, ...prev]
                  : [created, ...prev]
              );
              const [logs, advs] = await Promise.all([
                api.listAuditLogs(),
                created.report_track === "sos_emergency"
                  ? api.listAdvisories()
                  : Promise.resolve(advisories),
              ]);
              setAuditLogs(logs);
              if (created.report_track === "sos_emergency") {
                setAdvisories(advs);
              }
              showToast(
                created.clustered_into_existing
                  ? t.v02.clusteredSuccessToast
                  : t.reportModal.successTitle
              );
            }}
            onQueuedOffline={() => {
              setReportOpen(false);
              setOfflineQueueCount(getOfflineQueue().length);
              showToast(t.v02.offlineQueuedToast);
            }}
          />
        )}
      </div>
    );
  }

  // ============================================================================
  // LAYERS 2 & 3: FIELD COLLABORATOR (Light Teal) & GOVERNANCE (Light BIPAD)
  // ============================================================================
  const isGov = activeTier === "governance";
  const isLightPortal = activeModule === "incidents";
  const showFieldTopBar = !isGov;
  const showGovTopBar = isGov && !isLightPortal;
  const brandPrimaryBg = isGov ? "bg-[#164e87]" : "bg-[#0c4a6e]";
  const brandAccentBg = isGov ? "bg-[#c82333]" : "bg-[#0e7490]";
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
        {
          key: "announcements" as ModuleKey,
          label: t.rail.announcements,
          icon: Megaphone,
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
    <div className="flex h-screen flex-col overflow-hidden bg-[#f3f4f6] text-slate-900">
      {/* Unified Top Command Bar for Field Ops (all modules) and Governance Analytical Views (IbF/VisRisk/Settings) */}
      {(showFieldTopBar || showGovTopBar) && (
        <header
          className={`z-30 flex h-12 shrink-0 items-center justify-between gap-2 px-3 text-white shadow-sm sm:px-4 ${brandPrimaryBg}`}
        >
          <div className="flex min-w-0 items-center gap-2">
            <div
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${brandAccentBg} text-white`}
            >
              <Droplets className="h-4 w-4" />
            </div>
            <div className="flex shrink-0 items-center gap-1.5 whitespace-nowrap">
              <span className="text-xs font-bold tracking-tight xl:text-sm">
                {isGov ? t.bipad.portalName : t.bipad.fieldOpsName}
              </span>
              <span className="text-xs opacity-60">·</span>
              <span className="text-xs font-semibold text-white">
                {cityName}
              </span>
            </div>

            {/* Distinct Field Role Segmented Toggle: Field Verifier vs Rescue Unit */}
            {showFieldTopBar && (
              <div className="ml-0.5 flex shrink-0 items-center rounded-lg bg-[#083344] p-0.5 ring-1 ring-white/20">
                {(["field_verifier", "rescue_unit"] as const).map((r) => {
                  const active = role === r;
                  return (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setRole(r)}
                      className={`whitespace-nowrap rounded-md px-2 py-1 text-[11px] font-bold transition xl:px-2.5 ${
                        active
                          ? "bg-white text-[#0c4a6e] shadow-xs"
                          : "text-cyan-100 hover:text-white"
                      }`}
                    >
                      {t.workbench.roles[r]}
                    </button>
                  );
                })}
              </div>
            )}

            <div className="hidden shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-white/25 bg-slate-900/50 px-2 py-0.5 text-xs font-semibold text-white lg:flex tabular-nums">
              <CloudRain className="h-3.5 w-3.5 shrink-0" />
              <span>
                {!weather
                  ? t.weather.loading
                  : weather.offline_fallback
                  ? t.weather.offline
                  : (
                    <>
                      <span className="hidden xl:inline">{t.weather.live}: </span>
                      {weather.current_precipitation_mm} mm/h
                    </>
                  )}
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 xl:gap-2">
            {!isGov && (
            <select
              aria-label={t.v021.geofenceLabel}
              value={geofenceZoneId}
              onChange={(e) => {
                const nextZone = e.target.value;
                setGeofenceZoneId(nextZone);
                setFocusZoneId(nextZone || null);
              }}
              className="hidden max-w-[164px] shrink-0 rounded-lg border border-white/25 bg-slate-900/50 px-2 py-1 text-xs font-semibold text-white focus:outline-none md:block xl:max-w-[205px]"
            >
              <option value="" className="text-slate-900">
                {t.v021.geofenceShort}: {t.v021.geofenceAll}
              </option>
              {cityConfig.risk_zones.features.map((f) => {
                const zid = String(f.properties?.zone_id || "");
                const zname =
                  lang === "zh"
                    ? String(f.properties?.name_zh || f.properties?.name_en)
                    : String(f.properties?.name_en || f.properties?.name_zh);
                return (
                  <option key={zid} value={zid} className="text-slate-900">
                    {zname}
                  </option>
                );
              })}
            </select>
            )}

            <span
              title={t.v021.liveSyncTooltip}
              className="hidden items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/25 bg-slate-900/50 px-2 py-1 text-xs font-semibold text-white md:flex xl:px-2.5"
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  sseConnected ? "bg-emerald-400" : "bg-amber-300"
                }`}
              />
              <span className="hidden lg:inline">
                {sseConnected ? t.v02.liveSyncOn : t.v02.liveSyncReconnecting}
              </span>
            </span>

            {activeModule === "ibf" && (
              <button
                type="button"
                aria-label={
                  basemapTheme === "dark" ? t.header.themeLight : t.header.themeDark
                }
                title={
                  basemapTheme === "dark" ? t.header.themeLight : t.header.themeDark
                }
                onClick={() =>
                  setBasemapTheme((m) => (m === "dark" ? "light" : "dark"))
                }
                className="hidden items-center gap-1 whitespace-nowrap rounded-lg border border-white/25 bg-slate-900/55 px-2.5 py-1 text-xs font-semibold text-white hover:bg-slate-900/75 sm:flex"
              >
                {basemapTheme === "dark" ? (
                  <Sun className="h-3.5 w-3.5 text-amber-300" />
                ) : (
                  <Moon className="h-3.5 w-3.5 text-cyan-200" />
                )}
                <span className="hidden lg:inline">
                  {basemapTheme === "dark"
                    ? t.header.themeLight
                    : t.header.themeDark}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setLang(lang === "en" ? "zh" : "en")}
              className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-white/25 bg-slate-900/55 px-2.5 py-1 text-xs font-semibold text-white hover:bg-slate-900/75"
            >
              <Globe className="h-3.5 w-3.5" />
              <span>{lang === "en" ? "EN / 中文" : "中文 / EN"}</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTier(null)}
              className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-white px-2.5 py-1 text-xs font-bold text-[#0c4a6e] shadow-xs hover:bg-slate-100"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>{t.roleGate.switchRole}</span>
            </button>
          </div>
        </header>
      )}

      {/* Main Content Area + Right Vertical Rail */}
      <div className="flex flex-1 flex-col overflow-hidden md:flex-row">
        {/* Left BIPAD Portal Panel ONLY in Governance Incident mode (Field Ops uses dedicated Bottom Partition) */}
        {isGov && isLightPortal && (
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
                              <div className="min-w-0">
                                <h3 className="text-xs font-bold leading-snug text-slate-900">
                                  {getPoiTitle(poi, lang)}
                                </h3>
                                {(poi.report_track === "sos_emergency" ||
                                  (poi.report_count ?? 1) > 1) && (
                                  <div className="mt-1 flex flex-wrap items-center gap-1">
                                    {poi.report_track === "sos_emergency" && (
                                      <span className="inline-flex items-center gap-1 rounded bg-[#b91c1c] px-1.5 py-0.5 text-[10px] font-bold text-white">
                                        <Siren className="h-2.5 w-2.5" />
                                        <span>{t.v02.sosBadge}</span>
                                      </span>
                                    )}
                                    {(poi.report_count ?? 1) > 1 && (
                                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-700 tabular-nums">
                                        {t.v02.clusterBadgePrefix}
                                        {poi.report_count}{" "}
                                        {t.v02.clusterBadgeSuffix}
                                      </span>
                                    )}
                                  </div>
                                )}
                              </div>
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
                            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-500">
                              <span>
                                {t.bipad.sourcePrefix}:{" "}
                                <strong className="font-medium text-slate-700">
                                  {getPoiReporter(poi, lang)}
                                </strong>
                              </span>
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
                                className={`text-[11px] uppercase ${
                                  poi.user_vote === "confirm"
                                    ? "font-bold text-[#c82333]"
                                    : "font-semibold text-slate-600 hover:text-slate-900"
                                }`}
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
                auditLogs.map((log) => {
                  const locLog = localizeAuditLog(log, lang);
                  return (
                  <div
                    key={log.id}
                    className="rounded-lg border border-slate-200 bg-white p-3 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2 font-semibold text-slate-900">
                      <span>
                        {locLog.actor} ({locLog.role})
                      </span>
                      <span className="shrink-0 font-mono text-[11px] text-slate-500 tabular-nums">
                        {new Date(log.created_at).toLocaleTimeString()}
                      </span>
                    </div>
                    {locLog.poiTitle && (
                      <div className={`mt-0.5 text-[11px] font-semibold ${brandAccentText}`}>
                        {locLog.poiTitle}
                      </div>
                    )}
                    <div className="mt-1 text-[11px] text-slate-600">
                      {locLog.note}
                    </div>
                  </div>
                  );
                })
              )}
            </div>
          </aside>
        )}

        {/* Main Viewport Column: Map Canvas + (Optional Field Ops Bottom Work-Order Partition) */}
        <div className="flex flex-1 flex-col overflow-hidden">
          <div className="relative flex-1 overflow-hidden">
            <FloodMap
            cityConfig={cityConfig}
            pois={visiblePois}
            isCitizen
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
            communitiesGeoJson={
              earthImpact?.communities_geojson ?? earthLayers?.communities_geojson ?? null
            }
            populationGridGeoJson={
              earthImpact?.population_grid_geojson ??
              earthLayers?.population_grid_geojson ??
              null
            }
            showCommunities={showCommunities}
            showPopGrid={showPopGrid}
            onSelectCommunity={setSelectedCommunityId}
          />

          {selectedCommunity && (
            <div
              className={`pointer-events-auto absolute right-3 z-30 w-[290px] rounded-xl border border-slate-200 bg-white p-3.5 text-slate-900 shadow-2xl xl:w-[300px] ${
                activeModule === "ibf" ? "bottom-5" : "bottom-14"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] font-bold uppercase tracking-wide text-slate-600">
                    {t.v021.communityCardTitle}
                  </div>
                  <div className="mt-0.5 text-sm font-bold leading-snug">
                    {lang === "zh" ? selectedCommunity.name_zh : selectedCommunity.name_en}
                  </div>
                  <div className="text-[11px] text-slate-600">
                    {lang === "zh"
                      ? selectedCommunity.district_zh
                      : selectedCommunity.district_en}
                  </div>
                </div>
                <button
                  type="button"
                  aria-label={t.v021.close}
                  onClick={() => setSelectedCommunityId(null)}
                  className="rounded p-1 text-slate-500 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="mt-2 flex items-center justify-between">
                <span
                  className="rounded px-2 py-0.5 text-[11px] font-bold text-white"
                  style={{ backgroundColor: TIER_HEX[selectedCommunity.risk_tier] }}
                >
                  {t.riskTiers[selectedCommunity.risk_tier]}
                </span>
                <span className="font-mono text-xs font-bold tabular-nums">
                  {t.v021.riskScore} {selectedCommunity.risk_score.toFixed(1)} ·{" "}
                  {selectedCommunity.estimated_depth_cm} cm
                </span>
              </div>
              <dl className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px]">
                {(
                  [
                    [t.v021.households, selectedCommunity.households.toLocaleString()],
                    [t.v021.population, selectedCommunity.population.toLocaleString()],
                    [
                      t.v021.elderlyShare,
                      `${Math.round(selectedCommunity.elderly_ratio * 100)}%`,
                    ],
                    [t.v021.basementGarages, String(selectedCommunity.basement_garages)],
                    [t.v021.hand, `${selectedCommunity.hand_m.toFixed(1)} m`],
                    [t.v021.twi, selectedCommunity.twi_index.toFixed(2)],
                    [t.v021.impervious, `${selectedCommunity.impervious_pct}%`],
                  ] as const
                ).map(([label, value]) => (
                  <div key={label} className="flex items-center justify-between gap-2">
                    <dt className="text-slate-600">{label}</dt>
                    <dd className="font-mono font-bold tabular-nums text-slate-900">{value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          )}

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
              {/* Non-overlapping Top Map Utility Bar + Gov EN/Switch Controls */}
              <div className="pointer-events-none absolute left-3 right-12 top-3 z-20 flex flex-wrap items-center justify-between gap-2">
                <div className="pointer-events-auto hidden items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 shadow-md sm:flex">
                  <button
                    type="button"
                    aria-pressed={showRiskZones}
                    onClick={() => setShowRiskZones((v) => !v)}
                    className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-1 text-xs font-semibold ${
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
                  <button
                    type="button"
                    aria-pressed={showCommunities}
                    onClick={() => setShowCommunities((v) => !v)}
                    className={`shrink-0 whitespace-nowrap rounded-md px-2 py-1 text-xs font-semibold ${
                      showCommunities
                        ? "bg-slate-900 text-white"
                        : "text-slate-700 hover:bg-slate-100"
                    }`}
                  >
                    {t.v021.communitiesLayer}
                  </button>
                  <button
                    type="button"
                    aria-pressed={showPopGrid}
                    onClick={() => setShowPopGrid((v) => !v)}
                    className={`shrink-0 whitespace-nowrap rounded-md px-2 py-1 text-xs font-semibold ${
                      showPopGrid
                        ? "bg-slate-900 text-white"
                        : "text-slate-700 hover:bg-slate-100"
                    }`}
                  >
                    {t.v021.popGridLayer}
                  </button>
                  <div className="h-4 w-px bg-slate-200" />
                  <button
                    type="button"
                    onClick={() => {
                      setFocusZoneId(null);
                      setResetViewSignal((n) => n + 1);
                    }}
                    className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                  >
                    <MapPin className="h-3.5 w-3.5" />
                    <span>{t.bipad.fitCity}</span>
                  </button>
                  <div className="h-4 w-px bg-slate-200" />
                  <button
                    type="button"
                    onClick={() => loadAll()}
                    className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>{t.bipad.refresh}</span>
                  </button>
                </div>

                {isGov && (
                  <div className="pointer-events-auto ml-auto flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setLang(lang === "en" ? "zh" : "en")}
                      className="flex items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-800 shadow-md hover:bg-slate-50"
                    >
                      <Globe className="h-3.5 w-3.5 text-[#164e87]" />
                      <span>{lang === "en" ? "EN / 中文" : "中文 / EN"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTier(null)}
                      className="flex items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-800 shadow-md hover:bg-slate-50"
                    >
                      <LogOut className="h-3.5 w-3.5 text-[#c82333]" />
                      <span>{t.roleGate.switchRole}</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Incoming Live Broadcast Bar for Field Collaborator (Bidirectional Awareness) */}
              {!isGov &&
                advisories.length > 0 &&
                advisories[0].id !== fieldBannerDismissedId && (() => {
                  const latest = advisories[0];
                  const advTitle =
                    lang === "zh"
                      ? latest.title_zh || latest.title
                      : latest.title_en || latest.title;
                  const advMsg =
                    lang === "zh"
                      ? latest.message_zh || latest.message
                      : latest.message_en || latest.message;
                  const srcLabel =
                    t.advisorySources[
                      latest.source_role as keyof typeof t.advisorySources
                    ] || latest.issued_by_unit;
                  return (
                    <div className="pointer-events-auto absolute left-3 top-14 z-20 max-w-sm rounded-xl border border-cyan-300 bg-white/95 px-3 py-2 shadow-lg">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
                            <span className="rounded bg-[#0c4a6e] px-1.5 py-0 text-white">
                              {t.fieldDock.incomingBannerLabel} · {srcLabel}
                            </span>
                          </div>
                          <div className="mt-1 line-clamp-1 text-xs font-bold text-slate-900">
                            {advTitle}
                          </div>
                          <p className="mt-0.5 line-clamp-2 text-[11px] text-slate-600">
                            {advMsg}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setFieldBannerDismissedId(latest.id)}
                          className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })()}

              {/* Bottom-Left Floating White Hazards Legend */}
              <div className="pointer-events-auto absolute bottom-3 left-3 z-20 hidden rounded-lg border border-slate-200 bg-white/95 px-3 py-2 text-xs text-slate-800 shadow-md lg:block">
                <div className="font-bold text-slate-900">
                  {t.bipad.legendTitle}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-2.5 text-[11px]">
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

              {/* Bottom-Right Report Incident CTA (positioned clear of MapLibre zoom/compass controls & attribution) */}
              {!detailOpen && (
                <div className="pointer-events-auto absolute bottom-9 right-3 z-20 flex items-center gap-2">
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
                <section className="pointer-events-auto absolute bottom-3 left-3 right-3 top-14 z-30 flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white text-slate-900 shadow-2xl sm:left-auto sm:right-3 sm:w-[392px]">
                  <div className="flex shrink-0 items-start justify-between gap-2 border-b border-slate-200 bg-white px-4 pb-2.5 pt-3.5">
                    <div className="min-w-0">
                      <div
                        className={`flex items-center gap-1.5 text-xs font-bold ${brandAccentText}`}
                      >
                        <ShieldAlert className="h-4 w-4 shrink-0" />
                        <span>{t.workbench.aiCardTitle}</span>
                      </div>
                      <h3 className="mt-1 text-sm font-bold text-slate-900">
                        {getPoiTitle(selectedPoi, lang)}
                      </h3>
                      <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-slate-600">
                        {getPoiDesc(selectedPoi, lang) || "—"}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setDetailOpen(false)}
                      aria-label={t.v021.close}
                      className="shrink-0 rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="hud-scroll flex-1 overflow-y-auto px-4 py-3">

                  {selectedPoi.photo_url ? (
                    <img
                      src={resolveAssetUrl(selectedPoi.photo_url) ?? ""}
                      alt={getPoiTitle(selectedPoi, lang)}
                      className="max-h-28 w-full rounded-xl border border-slate-200 object-cover"
                    />
                  ) : (
                    <div className="flex items-center gap-2.5 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-600">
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

                  {/* Depth guidance summary omitted of Citizen-only geolocation controls */}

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
                        <div className="rounded-lg bg-white p-2">
                          <div className="text-[11px] text-slate-500">
                            {t.workbench.credibility}
                          </div>
                          <div className="mt-0.5 font-mono text-sm font-bold text-slate-900 tabular-nums">
                            {selectedPoi.verification.credibility_score}/100
                          </div>
                        </div>
                        <div className="rounded-lg bg-white p-2">
                          <div className="text-[11px] text-slate-500">
                            {t.workbench.priorityBoost}
                          </div>
                          <div className="mt-0.5 font-mono text-sm font-bold text-rose-700 tabular-nums">
                            +{selectedPoi.verification.risk_boost}
                          </div>
                        </div>
                        <div className="rounded-lg bg-white p-2">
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

                      {/* Hard Evidence Signals */}
                      <div className="rounded-lg bg-white p-2.5">
                        <div className="text-[11px] font-bold uppercase tracking-wider text-slate-700">
                          {t.v02.signalsHardTitle}
                        </div>
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          <span
                            className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                              selectedPoi.verification.exif_present
                                ? "bg-emerald-100 text-emerald-900"
                                : "bg-amber-100 text-[#92400e]"
                            }`}
                          >
                            {selectedPoi.verification.exif_present
                              ? t.v02.hardExifVerified
                              : t.v02.hardExifMissing}
                          </span>
                          {selectedPoi.verification.duplicate_detected ? (
                            <span className="rounded bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-[#991b1b]">
                              {t.v02.hardDhashDup}
                            </span>
                          ) : !selectedPoi.photo_url ? (
                            <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                              {t.v021.noPhotoAttached}
                            </span>
                          ) : (
                            <span className="rounded bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-900">
                              {t.v02.hardDhashUnique}
                            </span>
                          )}
                          <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-800 tabular-nums">
                            {t.v02.hardClusterCount}:{" "}
                            {selectedPoi.report_count ?? 1}
                          </span>
                          {Boolean(
                            selectedPoi.verification.forensics?.anomaly
                          ) && (
                            <span className="rounded bg-rose-100 px-2 py-0.5 text-[11px] font-bold text-[#991b1b]">
                              {t.v02.hardDepthMismatch}
                            </span>
                          )}
                          {Boolean(
                            selectedPoi.verification.forensics?.privacy_sanitized
                          ) && (
                            <span className="rounded bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-900">
                              {t.v021.privacyBadge}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Advisory Signals */}
                      <div className="space-y-1.5 rounded-lg bg-white p-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-bold uppercase tracking-wider text-[#0c4a6e]">
                            {t.v02.signalsAdvisoryTitle}
                          </span>
                          <span className="rounded bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-[#0c4a6e]">
                            {selectedPoi.verification.used_vision
                              ? t.workbench.visionUsed
                              : t.workbench.textForensicsMode}
                          </span>
                        </div>
                        <p className="leading-relaxed text-slate-700">
                          {lang === "zh"
                            ? selectedPoi.verification.summary_zh
                            : selectedPoi.verification.summary_en}
                        </p>
                        <p className="font-semibold leading-relaxed text-[#164e87]">
                          {lang === "zh"
                            ? selectedPoi.verification.recommended_action_zh
                            : selectedPoi.verification.recommended_action_en}
                        </p>
                        {selectedPoi.verification.fallback_reason && (
                          <p className="rounded-lg bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-900">
                            {t.workbench.fallbackNotice}:{" "}
                            {formatFallbackReason(
                              selectedPoi.verification.fallback_reason,
                              lang
                            )}
                          </p>
                        )}
                      </div>
                    </div>
                  )}
                  </div>

                  {/* Sticky Role & Status-Scoped Moderator / Field Dispatch Actions Footer */}
                  {(() => {
                    const isAdminGov = isGov && role === "command_admin";
                    const canApprove =
                      (isAdminGov || role === "field_verifier") &&
                      (selectedPoi.status === "pending_review" ||
                        (isAdminGov && selectedPoi.status === "rejected"));
                    const canReject =
                      (isAdminGov || role === "field_verifier") &&
                      (selectedPoi.status === "pending_review" ||
                        (isAdminGov && selectedPoi.status === "verified"));
                    const canClaim =
                      (isAdminGov || role === "rescue_unit") &&
                      selectedPoi.status === "verified";
                    const canResolve =
                      ((isAdminGov || role === "rescue_unit") &&
                        selectedPoi.status === "responding") ||
                      (isAdminGov && selectedPoi.status === "verified");
                    const canRelease =
                      (isAdminGov || role === "rescue_unit") &&
                      selectedPoi.status === "responding";
                    const hasAnyAction =
                      canApprove ||
                      canReject ||
                      canClaim ||
                      canResolve ||
                      canRelease;
                    return (
                      <div className="shrink-0 space-y-2 border-t border-slate-200 bg-slate-50 px-4 py-2.5">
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
                        {hasAnyAction ? (
                          <>
                            {(canClaim || isAdminGov) && (
                              <input
                                type="text"
                                value={assignedUnitInput}
                                onChange={(e) =>
                                  setAssignedUnitInput(e.target.value)
                                }
                                placeholder={t.workbench.assignedUnitPlaceholder}
                                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-base text-slate-900 placeholder:text-slate-500 focus:border-[#0369a1] focus:outline-none md:text-xs"
                              />
                            )}
                            <input
                              type="text"
                              value={moderatorNoteInput}
                              onChange={(e) =>
                                setModeratorNoteInput(e.target.value)
                              }
                              placeholder={t.workbench.moderatorNotePlaceholder}
                              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-base text-slate-900 placeholder:text-slate-500 focus:border-[#0369a1] focus:outline-none md:text-xs"
                            />
                            <div className="grid grid-cols-2 gap-2 pt-0.5">
                              {canApprove && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleReviewAction(selectedPoi, "verified")
                                  }
                                  className={`flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition ${brandAccentBg} text-white hover:brightness-110`}
                                >
                                  <ShieldCheck className="h-3.5 w-3.5" />
                                  <span>{t.workbench.actions.approve}</span>
                                </button>
                              )}
                              {canClaim && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleReviewAction(selectedPoi, "responding")
                                  }
                                  className={`flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition ${brandAccentBg} text-white hover:brightness-110`}
                                >
                                  <Truck className="h-3.5 w-3.5" />
                                  <span>{t.workbench.actions.claim}</span>
                                </button>
                              )}
                              {canResolve && (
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
                              )}
                              {canRelease && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleReviewAction(selectedPoi, "verified")
                                  }
                                  className="flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                                >
                                  <RotateCcw className="h-3.5 w-3.5" />
                                  <span>{t.v02.releasePoolBtn}</span>
                                </button>
                              )}
                              {canReject && (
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
                              )}
                            </div>
                          </>
                        ) : (
                          <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-600">
                            <span className="leading-relaxed">{t.v021.alreadyTriagedNote}</span>
                            <span
                              className={`shrink-0 rounded border px-1.5 py-0.5 text-[11px] font-semibold ${
                                LIGHT_STATUS_BADGE[selectedPoi.status]
                              }`}
                            >
                              {t.status[selectedPoi.status]}
                            </span>
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </section>
              )}
            </>
          )}

              {/* ==================== MODULE: IbF ANALYTICAL HUD (Unified Per-Tier Light Style) ==================== */}
          {activeModule === "ibf" && (() => {
            const rainBoostIbf = Math.min(2.2, Math.max(0, effectiveEarthRainMm) / 25.0);
            const dynOverallScore = ibf
              ? Math.min(10, ibf.overall_risk_score + rainBoostIbf * 0.65)
              : 5.5;
            const dynHazardScore = ibf
              ? Math.min(10, ibf.hazard_exposure + rainBoostIbf * 0.85)
              : 6.5;
            const scopedZoneFeat =
              focusZoneId || geofenceZoneId
                ? cityConfig.risk_zones.features.find(
                    (f) => f.properties?.zone_id === (focusZoneId || geofenceZoneId)
                  )
                : null;
            const scopedZoneLabel = scopedZoneFeat
              ? lang === "zh"
                ? String(scopedZoneFeat.properties?.name_zh || scopedZoneFeat.properties?.name_en)
                : String(scopedZoneFeat.properties?.name_en || scopedZoneFeat.properties?.name_zh)
              : `${cityName} · ${t.ibf.allBasins}`;
            const monthZhMap: Record<string, string> = {
              Jan: "1月", Feb: "2月", Mar: "3月", Apr: "4月", May: "5月", Jun: "6月",
              Jul: "7月", Aug: "8月", Sep: "9月", Oct: "10月", Nov: "11月", Dec: "12月",
            };
            return (
            <>
              <div className="hud-scroll pointer-events-none absolute left-3 top-3 z-20 flex max-h-[calc(100%-154px)] max-w-[calc(100%-24px)] flex-col items-start gap-2.5 overflow-y-auto lg:flex-row">
                <div className="pointer-events-auto w-full max-w-[344px] space-y-2 sm:w-[310px] xl:w-[344px]">
                  <div className="overflow-hidden rounded-xl border border-slate-200 bg-white/95 shadow-lg">
                    <div
                      className={`flex items-center justify-between px-3 py-2 text-xs font-bold text-white ${brandPrimaryBg}`}
                    >
                      <span>{t.ibf.summaryTitle}</span>
                      {(focusZoneId || geofenceZoneId) && (
                        <button
                          type="button"
                          onClick={() => {
                            setFocusZoneId(null);
                            setGeofenceZoneId("");
                            setResetViewSignal((n) => n + 1);
                          }}
                          className="rounded bg-white/20 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-white/30"
                        >
                          {t.ibf.clearFilter}
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-3 border-b border-slate-200 bg-slate-100 px-3 py-1 text-[11px] font-bold text-slate-700">
                      <span className="col-span-2">{t.ibf.colMunicipality}</span>
                      <span className="text-right">{t.ibf.colZones}</span>
                    </div>
                    <div className="grid grid-cols-3 items-center px-3 py-2 text-xs text-slate-900">
                      <span className="col-span-2 truncate font-semibold">
                        {scopedZoneLabel}
                      </span>
                      <span
                        className={`text-right font-mono font-bold tabular-nums ${brandAccentText}`}
                      >
                        {scopedZoneFeat ? 1 : cityConfig.risk_zones.features.length}
                      </span>
                    </div>
                  </div>

                  <div className="flex overflow-hidden rounded-xl border border-slate-200 bg-white/95 shadow-lg">
                    <div className="flex w-[104px] shrink-0 flex-col border-r border-slate-200 bg-slate-50">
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
                          className={`border-b border-slate-200 px-2.5 py-2.5 text-left text-xs font-bold leading-snug transition last:border-b-0 ${
                            ibfTab === tabKey
                              ? `${brandAccentBg} text-white`
                              : "text-slate-700 hover:bg-slate-100"
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>

                    <div className="min-w-0 flex-1 p-2.5 text-xs text-slate-900 sm:p-3">
                      {ibfTab === "existing" && (
                        <div className="space-y-2">
                          <div>
                            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-700">
                              <span>{t.ibf.riskScoreLabel}</span>
                              <span className="font-mono font-bold text-slate-900 tabular-nums">
                                {dynOverallScore.toFixed(2)}
                              </span>
                            </div>
                            <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-200">
                              <div
                                className="h-full rounded-full bg-gradient-to-r from-emerald-500 via-amber-500 to-rose-600"
                                style={{
                                  width: `${Math.min(100, (dynOverallScore / 10) * 100)}%`,
                                }}
                              />
                            </div>
                          </div>

                          <div className="space-y-1.5 border-t border-slate-200 pt-2">
                            {[
                              [t.ibf.hazardExposure, dynHazardScore, "#d9532f"],
                              [t.ibf.vulnerability, ibf?.vulnerability ?? 5.2, "#d97706"],
                              [t.ibf.copingDeficit, ibf?.lack_of_coping_capacity ?? 4.0, isGov ? "#164e87" : "#0e7490"],
                            ].map(([label, score, barColor]) => (
                              <div key={String(label)}>
                                <div className="flex items-center justify-between text-[11px] text-slate-700">
                                  <span>{label}</span>
                                  <span className="font-mono font-semibold tabular-nums text-slate-900">
                                    {Number(score).toFixed(1)}
                                  </span>
                                </div>
                                <div className="mt-0.5 h-1.5 w-full rounded-full bg-slate-200">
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
                          <div className="text-[11px] font-medium text-slate-600">
                            {t.ibf.exposedHouseholds}
                          </div>
                          <div
                            className={`font-mono text-2xl font-bold tabular-nums ${brandAccentText}`}
                          >
                            {(earthImpact?.totals.exposed_households ?? totalExposedHouseholds).toLocaleString()}
                          </div>
                          <div className="space-y-1 border-t border-slate-200 pt-2 text-[11px] text-slate-700">
                            {(earthImpact?.communities.slice(0, 3) || []).map((comm) => (
                              <button
                                key={comm.community_id}
                                type="button"
                                onClick={() => {
                                  setSelectedCommunityId(comm.community_id);
                                  setFocusZoneId(comm.zone_id || null);
                                  setShowCommunities(true);
                                }}
                                className="flex w-full items-center justify-between rounded px-1.5 py-1 text-left hover:bg-slate-100"
                              >
                                <span className="truncate pr-2 font-medium text-slate-800">
                                  {lang === "zh" ? comm.name_zh : comm.name_en}
                                </span>
                                <span className="shrink-0 font-mono font-bold tabular-nums text-[#b91c1c]">
                                  {comm.exposed_households.toLocaleString()}
                                </span>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {ibfTab === "impacted" && (
                        <div className="space-y-2">
                          <div className="text-[11px] font-medium text-slate-600">
                            {t.ibf.impactedSubTitle}
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <div className="rounded-lg bg-slate-100 p-2">
                              <div className="text-[11px] text-slate-600">
                                {t.ibf.activeCrowdSignals}
                              </div>
                              <div className="mt-0.5 font-mono text-lg font-bold text-[#b91c1c] tabular-nums">
                                {incidentKpis.verified + incidentKpis.responding}
                              </div>
                            </div>
                            <div className="rounded-lg bg-slate-100 p-2">
                              <div className="text-[11px] text-slate-600">
                                {t.workbench.kpiPending}
                              </div>
                              <div className="mt-0.5 font-mono text-lg font-bold text-[#92400e] tabular-nums">
                                {incidentKpis.pending}
                              </div>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleSwitchModule("incidents")}
                            className={`w-full rounded-lg py-1.5 text-center text-xs font-semibold text-white transition hover:brightness-110 ${brandAccentBg}`}
                          >
                            {isGov ? t.rail.incidents : t.rail.fieldQueue} →
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Unobtrusive Future Risk Data Baseline Note */}
                  <div className="rounded-lg bg-white/95 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 shadow-sm">
                    {t.ibf.baselineBadge}
                  </div>
                </div>

                {/* 5-Tier Colored Risk Pill Stack */}
                <div className="pointer-events-auto rounded-xl border border-slate-200 bg-white/95 p-2 shadow-lg lg:w-[144px] xl:w-[158px]">
                  <div className="mb-1.5 text-[11px] font-bold text-slate-800">
                    {t.ibf.riskTierStackTitle}
                  </div>
                  <div className="flex flex-wrap gap-1.5 lg:flex-col">
                    {RISK_TIER_META.map((tier) => {
                      const active = selectedTierFilter === tier.key;
                      const count = tierExposureCounts[tier.key];
                      return (
                        <button
                          key={tier.key}
                          type="button"
                          aria-pressed={active}
                          onClick={() => {
                            const nextTier = active ? null : tier.key;
                            setSelectedTierFilter(nextTier);
                            if (nextTier && earthImpact?.communities) {
                              const match = earthImpact.communities.find(
                                (c) => c.risk_tier === nextTier
                              );
                              if (match) {
                                setSelectedCommunityId(match.community_id);
                                setFocusZoneId(match.zone_id || null);
                                setShowCommunities(true);
                              }
                            }
                          }}
                          style={{ backgroundColor: tier.color }}
                          className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-1 text-left shadow-xs transition ${tier.textClass} ${
                            active
                              ? "ring-2 ring-slate-900 scale-[1.02]"
                              : "opacity-95 hover:opacity-100"
                          }`}
                        >
                          <span className="font-mono text-xs font-bold tabular-nums sm:text-sm">
                            {count.toLocaleString()}
                          </span>
                          <span className="text-[11px] font-semibold leading-tight">
                            {t.riskTiers[tier.key]}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Top-Right Light Legend & Opacity */}
              <div className="hud-scroll pointer-events-auto absolute right-3 top-[110px] z-20 hidden max-h-[calc(100%-255px)] w-[216px] flex-col gap-2 overflow-y-auto sm:flex">
                {!selectedCommunity && (
                  <div className="rounded-xl border border-slate-200 bg-white/95 p-2.5 text-xs text-slate-900 shadow-lg">
                    <div className="font-bold tracking-wide text-slate-900">
                      {t.ibf.legendRiskScore}
                    </div>
                    <div className="mt-1.5 space-y-1">
                      {RISK_TIER_META.map((tier) => (
                        <div
                          key={tier.key}
                          className="flex items-center justify-between text-[11px]"
                        >
                          <span className="text-slate-700">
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
                )}

                <div className="rounded-xl border border-slate-200 bg-white/95 p-3 text-xs text-slate-900 shadow-lg">
                  <div className="font-bold tracking-wide text-slate-900">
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
                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-1.5 border-t border-slate-200 pt-2">
                    <button
                      type="button"
                      aria-pressed={showRiskZones}
                      onClick={() => setShowRiskZones((v) => !v)}
                      className={`flex shrink-0 items-center gap-1 whitespace-nowrap text-[11px] font-bold ${
                        showRiskZones ? brandAccentText : "text-slate-500"
                      }`}
                    >
                      <Layers className="h-3.5 w-3.5" />
                      <span>{t.ibf.riskLayerToggle}</span>
                    </button>
                    <button
                      type="button"
                      aria-pressed={showCommunities}
                      onClick={() => setShowCommunities((v) => !v)}
                      className={`shrink-0 whitespace-nowrap text-[11px] font-bold ${
                        showCommunities ? brandAccentText : "text-slate-500"
                      }`}
                    >
                      {t.v021.communitiesLayer}
                    </button>
                    <button
                      type="button"
                      aria-pressed={showPopGrid}
                      onClick={() => setShowPopGrid((v) => !v)}
                      className={`shrink-0 whitespace-nowrap text-[11px] font-bold ${
                        showPopGrid ? brandAccentText : "text-slate-500"
                      }`}
                    >
                      {t.v021.popGridLayer}
                    </button>
                    <span className="font-mono text-[11px] font-semibold text-slate-700 tabular-nums">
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
                    className={`mt-1 w-full ${
                      isGov ? "accent-[#c82333]" : "accent-[#0e7490]"
                    }`}
                  />
                </div>
              </div>

              {/* 7-Day Forecast Timeline Scrubber (Unified Light Style) */}
              {dailyForecast.length > 0 && (
                <div className="pointer-events-auto absolute bottom-5 left-3 z-20 hidden w-[min(590px,calc(100%-324px))] rounded-xl border border-slate-200 bg-white/95 px-3 py-2 text-slate-900 shadow-xl sm:block">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-bold text-slate-900">
                      {t.ibf.timelineTitle}
                    </span>
                    {activeDay && (
                      <span
                        className={`rounded px-2 py-0.5 font-bold ${
                          activeDay.mode === "activate"
                            ? "bg-rose-100 text-[#991b1b]"
                            : isGov
                            ? "bg-blue-100 text-[#164e87]"
                            : "bg-teal-100 text-[#0c4a6e]"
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
                              ? isGov
                                ? "border-[#c82333] bg-[#c82333] text-white shadow-xs"
                                : "border-[#0e7490] bg-[#0e7490] text-white shadow-xs"
                              : isActivate
                              ? "border-rose-300 bg-rose-50 text-[#991b1b] hover:bg-rose-100"
                              : isWatchRain
                              ? "border-amber-300 bg-amber-50 text-[#92400e] hover:bg-amber-100"
                              : "border-slate-200 bg-slate-50 text-slate-800 hover:bg-slate-100"
                          }`}
                        >
                          <div className="text-[11px] font-medium">
                            {lang === "zh"
                              ? monthZhMap[day.month_en] || day.month_en
                              : day.month_en}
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
            );
          })()}

          {/* ==================== MODULE: VISRISK EXPLORER (Unified Governance Light BIPAD Style) ==================== */}
          {activeModule === "visrisk" && isGov && (
            <>
              <aside className="hud-scroll pointer-events-auto flex max-h-[54vh] flex-col gap-2 overflow-y-auto border border-slate-200 bg-[#f3f4f6] p-3 text-slate-900 shadow-2xl md:absolute md:bottom-3 md:left-3 md:top-3 md:z-20 md:max-h-none md:w-[374px] md:rounded-xl">
                <div className="border-b border-slate-200 pb-2.5">
                  <div className="inline-flex items-center rounded bg-[#164e87] px-2 py-0.5 text-[11px] font-bold text-white">
                    VisRisk · {cityName}
                  </div>
                  <h1 className="mt-1.5 font-serif text-xl font-bold tracking-tight text-slate-900">
                    {t.visrisk.titlePrefix} {cityName}
                  </h1>
                  <div className="mt-2 flex flex-wrap gap-2.5 text-[11px] font-medium text-slate-700">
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
                  <label className="block text-xs font-bold text-slate-800">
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
                          className={`rounded-lg px-2 py-2 text-xs font-bold tabular-nums transition ${
                            active
                              ? "bg-[#c82333] text-white shadow-xs"
                              : "border border-slate-200 bg-white text-slate-800 hover:bg-slate-50"
                          }`}
                        >
                          {rp.period_years} {t.visrisk.yearsSuffix}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="rounded-xl bg-white p-3.5 shadow-xs">
                  <div className="text-xs font-bold text-slate-900">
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
                                    ? "font-bold text-[#c82333]"
                                    : "font-medium text-slate-700"
                                }
                              >
                                {rp.period_years} {t.visrisk.yearsSuffix}
                              </span>
                              <span className="font-mono font-bold tabular-nums text-slate-900">
                                {rp.exposed_households.toLocaleString()}
                              </span>
                            </div>
                            <div className="h-3.5 w-full rounded bg-slate-100 p-0.5">
                              <div
                                className="h-full rounded-sm transition-all duration-300"
                                style={{
                                  width: `${pct}%`,
                                  backgroundColor: isSelected
                                    ? "#c82333"
                                    : "#164e87",
                                }}
                              />
                            </div>
                          </div>
                        );
                      })}
                  </div>
                  <div className="mt-2 flex items-center justify-between border-t border-slate-200 pt-1.5 font-mono text-[11px] text-slate-600 tabular-nums">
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

                {earthImpact && (
                  <div className="rounded-xl bg-white p-3.5 shadow-xs">
                    <div className="text-xs font-bold text-slate-900">
                      {t.v021.exposedPopulation}
                    </div>
                    <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#c82333]">
                      {earthImpact.totals.exposed_population.toLocaleString()}
                    </div>
                    <div className="mt-1.5 grid grid-cols-3 gap-2 text-[11px]">
                      <div>
                        <div className="text-slate-600">{t.v021.households}</div>
                        <div className="font-mono font-bold tabular-nums text-slate-900">
                          {earthImpact.totals.exposed_households.toLocaleString()}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-600">{t.v021.exposedElderly}</div>
                        <div className="font-mono font-bold tabular-nums text-slate-900">
                          {earthImpact.totals.vulnerable_elderly_pop.toLocaleString()}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-600">{t.v021.exposedGarages}</div>
                        <div className="font-mono font-bold tabular-nums text-slate-900">
                          {earthImpact.totals.basement_garages_at_risk}
                        </div>
                      </div>
                    </div>
                    <div className="mt-3 border-t border-slate-200 pt-2 text-[11px] font-bold uppercase tracking-wide text-slate-600">
                      {t.v021.topExposed}
                    </div>
                    <div className="mt-1 space-y-0.5">
                      {earthImpact.communities.slice(0, 4).map((c) => (
                        <button
                          key={c.community_id}
                          type="button"
                          onClick={() => {
                            setSelectedCommunityId(c.community_id);
                            setShowCommunities(true);
                          }}
                          className="flex w-full items-center justify-between gap-2 rounded px-1.5 py-1 text-left text-xs hover:bg-slate-100"
                        >
                          <span className="truncate font-medium text-slate-800">
                            {lang === "zh" ? c.name_zh : c.name_en}
                          </span>
                          <span
                            className="shrink-0 font-mono font-bold tabular-nums"
                            style={{ color: TIER_HEX[c.risk_tier] }}
                          >
                            {c.risk_score.toFixed(1)}
                          </span>
                        </button>
                      ))}
                    </div>
                    <label className="mt-2.5 flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 py-1.5 text-[11px] font-bold text-slate-800 hover:bg-slate-100">
                      <Upload className="h-3 w-3" />
                      <span>{t.v021.importGeojson}</span>
                      <input
                        type="file"
                        accept=".geojson,.json,application/geo+json,application/json"
                        className="hidden"
                        onChange={(e) => {
                          void handleImportCommunities(e.target.files?.[0] ?? null);
                          e.target.value = "";
                        }}
                      />
                    </label>
                  </div>
                )}

                {activeStory && (
                  <div className="rounded-xl bg-white p-3.5 shadow-xs">
                    <div className="text-[11px] font-bold uppercase tracking-wide text-[#164e87]">
                      {t.visrisk.storyTitle} · {storyStepIndex + 1}/
                      {storySteps.length}
                    </div>
                    <div className="mt-1 text-sm font-bold text-slate-900">
                      {lang === "zh"
                        ? activeStory.title_zh
                        : activeStory.title_en}
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-slate-700">
                      {lang === "zh"
                        ? activeStory.narrative_zh
                        : activeStory.narrative_en}
                    </p>
                  </div>
                )}

                <div className="rounded-lg bg-white px-2.5 py-2 text-[11px] font-medium text-slate-600 shadow-xs">
                  {t.ibf.baselineBadge}
                </div>

                {storySteps.length > 0 && (
                  <div className="mt-auto flex items-center justify-between border-t border-slate-200 pt-3">
                    <button
                      type="button"
                      aria-label={t.v021.prevStepAria}
                      title={t.v021.prevStepAria}
                      onClick={() =>
                        setStoryStepIndex((i) =>
                          i === 0 ? storySteps.length - 1 : i - 1
                        )
                      }
                      className="flex h-8 w-8 items-center justify-center rounded-full border border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                    <div className="flex items-center gap-1.5">
                      {storySteps.map((s, idx) => (
                        <button
                          key={s.step}
                          type="button"
                          onClick={() => setStoryStepIndex(idx)}
                          className={`flex h-7 w-7 items-center justify-center rounded-full border font-mono text-xs font-bold tabular-nums transition ${
                            idx === storyStepIndex
                              ? "border-[#164e87] bg-[#164e87] text-white"
                              : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                          }`}
                        >
                          {s.step}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      aria-label={t.v021.nextStepAria}
                      title={t.v021.nextStepAria}
                      onClick={() =>
                        setStoryStepIndex((i) => (i + 1) % storySteps.length)
                      }
                      className="flex h-8 w-8 items-center justify-center rounded-full border border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>
                )}
              </aside>

              <div className="pointer-events-auto absolute right-3 top-[116px] z-20 hidden w-[224px] flex-col gap-2.5 sm:flex">
                <div className="rounded-xl border border-slate-200 bg-white/95 p-3 text-xs text-slate-900 shadow-lg">
                  <div className="flex items-center justify-between font-bold text-slate-900">
                    <span>{t.visrisk.opacityTitle}</span>
                    <span className="font-mono text-[#c82333] tabular-nums">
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
                    className="mt-2 w-full accent-[#c82333]"
                  />
                  <div className="mt-1 flex justify-between font-mono text-[11px] text-slate-600">
                    <span>0</span>
                    <span>0.5</span>
                    <span>1</span>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white/95 p-3 text-xs text-slate-900 shadow-lg">
                  <div className="font-bold tracking-wide text-slate-900">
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
                    className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 py-1.5 text-[11px] font-bold text-slate-800 hover:bg-slate-100"
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>{t.visrisk.resetView}</span>
                  </button>
                </div>
              </div>
            </>
          )}

          {/* ==================== MODULE: GOVERNANCE ANNOUNCEMENTS STUDIO (AI Draft + Publish) ==================== */}
          {activeModule === "announcements" && isGov && (
            <div className="hud-scroll absolute inset-0 z-40 overflow-y-auto bg-[#f3f4f6] p-2.5 text-slate-900 md:p-3">
              <div className="mx-auto grid max-w-6xl items-start gap-4 lg:grid-cols-12">
                <section className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm lg:col-span-6">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <Megaphone className="h-4 w-4 text-[#c82333]" />
                        <h2 className="text-sm font-bold text-slate-900">
                          {t.govAnnouncements.title}
                        </h2>
                      </div>
                      <p className="mt-0.5 text-xs text-slate-600">
                        {t.govAnnouncements.subtitle}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={govDrafting}
                      onClick={handleGovAiDraft}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-amber-100 px-3 py-1.5 text-xs font-bold text-[#92400e] hover:bg-amber-200 disabled:opacity-60"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>
                        {govDrafting
                          ? t.govAnnouncements.drafting
                          : t.govAnnouncements.aiDraftBtn}
                      </span>
                    </button>
                  </div>

                  {govDraftMeta && (
                    <div className="mt-1.5 rounded-lg bg-amber-50 px-3 py-1 text-[11px] font-semibold text-[#92400e]">
                      {t.v021.aiDraftPrefix}: {govDraftMeta.provider}/{govDraftMeta.model}
                      {govDraftMeta.fallback_reason
                        ? ` (${formatFallbackReason(govDraftMeta.fallback_reason, lang)})`
                        : ""}
                    </div>
                  )}

                  <form
                    onSubmit={handlePublishGovAnnouncement}
                    className="mt-2 space-y-2"
                  >
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <div>
                        <label className="block text-xs font-bold text-slate-800">
                          {t.fieldDock.targetZoneLabel}
                        </label>
                        <select
                          value={govZoneId}
                          onChange={(e) => setGovZoneId(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-1 text-base text-slate-900 md:text-xs"
                        >
                          <option value="">{t.fieldDock.citywideOption}</option>
                          {cityConfig.risk_zones.features.map((f) => {
                            const zId = String(f.properties?.zone_id || "");
                            const zName =
                              lang === "zh"
                                ? String(
                                    f.properties?.name_zh ||
                                      f.properties?.name_en
                                  )
                                : String(
                                    f.properties?.name_en ||
                                      f.properties?.name_zh
                                  );
                            return (
                              <option key={zId} value={zId}>
                                {zName}
                              </option>
                            );
                          })}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-800">
                          {t.v021.issuingUnitLabel}
                        </label>
                        <input
                          type="text"
                          value={govUnitName}
                          onChange={(e) => setGovUnitName(e.target.value)}
                          placeholder={t.v021.defaultGovUnit}
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-1 text-base text-slate-900 placeholder:text-slate-500 md:text-xs"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold text-slate-800">
                        {t.fieldDock.severityLabel}:
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {(["detour", "warning", "evacuate"] as const).map(
                          (sev) => (
                            <button
                              key={sev}
                              type="button"
                              onClick={() => setGovSeverity(sev)}
                              className={`rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                                govSeverity === sev
                                  ? "bg-[#164e87] text-white"
                                  : "border border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100"
                              }`}
                            >
                              {t.fieldDock.severities[sev]}
                            </button>
                          )
                        )}
                      </div>
                    </div>

                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-2">
                      <div className="text-xs font-bold text-[#164e87]">
                        {t.govAnnouncements.enSection}
                      </div>
                      <input
                        type="text"
                        value={govTitleEn}
                        onChange={(e) => setGovTitleEn(e.target.value)}
                        placeholder={t.fieldDock.advisoryTitlePlaceholder}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1 text-base text-slate-900 placeholder:text-slate-500 md:text-xs"
                      />
                      <textarea
                        rows={5}
                        value={govMsgEn}
                        onChange={(e) => setGovMsgEn(e.target.value)}
                        placeholder={t.fieldDock.advisoryMessagePlaceholder}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1 text-base leading-snug text-slate-900 placeholder:text-slate-500 md:text-xs"
                      />
                    </div>

                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-2">
                      <div className="text-xs font-bold text-[#164e87]">
                        {t.govAnnouncements.zhSection}
                      </div>
                      <input
                        type="text"
                        value={govTitleZh}
                        onChange={(e) => setGovTitleZh(e.target.value)}
                        placeholder="请输入中文公告标题（可由 AI 一键生成后修改）"
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1 text-base text-slate-900 placeholder:text-slate-500 md:text-xs"
                      />
                      <textarea
                        rows={4}
                        value={govMsgZh}
                        onChange={(e) => setGovMsgZh(e.target.value)}
                        placeholder="请输入中文避险与调度正文..."
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1 text-base leading-snug text-slate-900 placeholder:text-slate-500 md:text-xs"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={govPublishing}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#c82333] px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-red-800 disabled:opacity-60"
                    >
                      <Megaphone className="h-4 w-4" />
                      <span>
                        {govPublishing
                          ? t.govAnnouncements.publishing
                          : t.govAnnouncements.publishBtn}
                      </span>
                    </button>
                  </form>
                </section>

                <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-6">
                  <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                    <h3 className="text-base font-bold text-slate-900">
                      {t.govAnnouncements.feedTitle} ({advisories.length})
                    </h3>
                  </div>
                  <div className="mt-3 space-y-3">
                    {advisories.map((adv) => {
                      const advTitle =
                        lang === "zh"
                          ? adv.title_zh || adv.title
                          : adv.title_en || adv.title;
                      const advMsg =
                        lang === "zh"
                          ? adv.message_zh || adv.message
                          : adv.message_en || adv.message;
                      const srcLabel =
                        t.advisorySources[
                          adv.source_role as keyof typeof t.advisorySources
                        ] || adv.issued_by_unit;
                      return (
                        <div
                          key={adv.id}
                          className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${
                                  adv.source_role === "governance"
                                    ? "bg-[#164e87] text-white"
                                    : adv.source_role === "rescue_unit"
                                    ? "bg-[#0e7490] text-white"
                                    : adv.source_role === "field_verifier"
                                    ? "bg-[#0c4a6e] text-white"
                                    : "bg-amber-100 text-[#92400e]"
                                }`}
                              >
                                {t.govAnnouncements.fromPrefix}: {srcLabel}
                              </span>
                              <span className="rounded bg-white px-2 py-0.5 text-[11px] font-bold text-slate-700 ring-1 ring-slate-200">
                                {t.fieldDock.severities[adv.severity] ||
                                  adv.severity}
                              </span>
                            </div>
                            <span className="text-[11px] text-slate-600">
                              {adv.zone_id
                                ? lang === "zh"
                                  ? adv.zone_name_zh
                                  : adv.zone_name_en
                                : t.fieldDock.citywideOption}
                            </span>
                          </div>
                          <h4 className="mt-2 font-bold text-slate-900">
                            {advTitle}
                          </h4>
                          <p className="mt-1 leading-relaxed text-slate-700">
                            {advMsg}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </section>
              </div>
            </div>
          )}

          {/* ==================== MODULE: SETTINGS OVERLAY (Unified Governance Light BIPAD Style) ==================== */}
          {activeModule === "settings" && isGov && (
            <div className="hud-scroll absolute inset-0 z-40 overflow-y-auto bg-[#f3f4f6] p-4 text-slate-900 md:p-6">
              <div className="mx-auto grid max-w-5xl items-start gap-5 lg:grid-cols-2">
                <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                  <div className="flex items-center gap-2">
                    <Bot className="h-5 w-5 text-[#164e87]" />
                    <h2 className="text-base font-bold text-slate-900">
                      {t.settings.aiTitle}
                    </h2>
                  </div>
                  <p className="mt-1 text-xs text-slate-600">
                    {t.settings.aiDesc}
                  </p>

                  {aiSettings && (
                    <form onSubmit={handleSaveAi} className="mt-4 space-y-4">
                      <div>
                        <label className="block text-xs font-bold text-slate-800">
                          {t.settings.providerLabel}
                        </label>
                        <div className="mt-2 flex flex-wrap gap-2">
                          {Object.entries(aiSettings.presets).map(
                            ([key, preset]) => (
                              <button
                                key={key}
                                type="button"
                                onClick={() => handlePresetClick(key)}
                                className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                                  aiForm.provider === key
                                    ? "border-[#164e87] bg-[#164e87] text-white"
                                    : "border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100"
                                }`}
                              >
                                {preset.label}
                              </button>
                            )
                          )}
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-800">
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
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-base text-slate-900 disabled:opacity-50 md:text-xs"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-800">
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
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-base text-slate-900 disabled:opacity-50 md:text-xs"
                        />
                      </div>

                      <div>
                        <div className="flex items-center justify-between">
                          <label className="block text-xs font-bold text-slate-800">
                            {t.settings.apiKeyLabel}
                          </label>
                          <span
                            className={`text-[11px] font-bold ${
                              aiSettings.api_key_configured
                                ? "text-[#15803d]"
                                : "text-[#92400e]"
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
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-base text-slate-900 placeholder:text-slate-500 disabled:opacity-50 md:text-xs"
                        />
                      </div>

                      <label className="flex items-center gap-2 text-xs font-medium text-slate-800">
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
                          className="h-4 w-4 accent-[#164e87]"
                        />
                        <span>{t.settings.visionLabel}</span>
                      </label>

                      <label className="flex items-center gap-2 text-xs font-medium text-slate-800">
                        <input
                          type="checkbox"
                          checked={aiForm.privacy_blur_enabled}
                          onChange={(e) =>
                            setAiForm((p) => ({
                              ...p,
                              privacy_blur_enabled: e.target.checked,
                            }))
                          }
                          className="h-4 w-4 accent-[#164e87]"
                        />
                        <span>{t.v021.privacyBlurLabel}</span>
                      </label>

                      <div className="flex flex-wrap gap-3 pt-1">
                        <button
                          type="submit"
                          disabled={savingAi}
                          className="rounded-lg bg-[#164e87] px-4 py-2 text-xs font-bold text-white hover:brightness-110 disabled:opacity-60"
                        >
                          {savingAi
                            ? t.settings.saving
                            : t.settings.saveAiBtn}
                        </button>
                        <button
                          type="button"
                          disabled={testingAi}
                          onClick={handleTestAi}
                          className="rounded-lg border border-[#164e87] bg-white px-4 py-2 text-xs font-bold text-[#164e87] hover:bg-blue-50 disabled:opacity-60"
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
                              ? "border-emerald-300 bg-emerald-50 text-emerald-900"
                              : "border-rose-300 bg-rose-50 text-rose-900"
                          }`}
                        >
                          <div className="font-bold">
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
                  <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                    <h2 className="text-base font-bold text-slate-900">
                      {t.v021.earthTitle}
                    </h2>
                    <p className="mt-1 text-xs text-slate-600">{t.v021.earthDesc}</p>
                    <dl className="mt-3 grid grid-cols-3 gap-3 text-xs">
                      <div className="rounded-xl bg-slate-50 p-3">
                        <dt className="text-slate-600">{t.v021.communitiesCount}</dt>
                        <dd className="mt-1 font-mono font-bold tabular-nums text-slate-900">
                          {earthLayers?.communities_count ?? 0}
                        </dd>
                      </div>
                      <div className="rounded-xl bg-slate-50 p-3">
                        <dt className="text-slate-600">{t.v021.popGridCount}</dt>
                        <dd className="mt-1 font-mono font-bold tabular-nums text-slate-900">
                          {earthLayers?.pop_grid_cells ?? 0}
                        </dd>
                      </div>
                      <div className="rounded-xl bg-slate-50 p-3">
                        <dt className="text-slate-600">{t.v021.dataSource}</dt>
                        <dd className="mt-1 font-semibold text-slate-900">
                          {earthLayers?.data_source === "municipal_override"
                            ? t.v021.sourceOverride
                            : t.v021.sourceProfile}
                        </dd>
                      </div>
                    </dl>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={geeSyncing}
                        onClick={() => void handleGeeSync()}
                        className="rounded-lg bg-[#164e87] px-3 py-2 text-xs font-bold text-white hover:brightness-110 disabled:opacity-60"
                      >
                        {geeSyncing ? t.v021.geeSyncingBtn : t.v021.geeSyncBtn}
                      </button>
                      <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-800 hover:bg-slate-100">
                        <Upload className="h-3.5 w-3.5" />
                        <span>{t.v021.importGeojson}</span>
                        <input
                          type="file"
                          accept=".geojson,.json,application/geo+json,application/json"
                          className="hidden"
                          onChange={(e) => {
                            void handleImportCommunities(e.target.files?.[0] ?? null);
                            e.target.value = "";
                          }}
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() => void handleResetCommunities()}
                        className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-800 hover:bg-slate-50"
                      >
                        {t.v021.resetDefault}
                      </button>
                    </div>
                    {geeReport && (
                      <div className="mt-3 rounded-xl bg-slate-50 p-3 text-[11px] text-slate-700">
                        <div className="font-bold text-slate-900">{geeReport.mode}</div>
                        <div className="mt-0.5">{geeReport.note}</div>
                      </div>
                    )}
                  </section>

                  <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                    <h2 className="text-base font-bold text-slate-900">
                      {t.settings.languageTitle}
                    </h2>
                    <p className="mt-1 text-xs text-slate-600">
                      {t.settings.languageDesc}
                    </p>
                    <div className="mt-3 flex gap-3">
                      <button
                        type="button"
                        onClick={() => setLang("en")}
                        className={`flex-1 rounded-xl border px-4 py-2 text-sm font-bold transition ${
                          lang === "en"
                            ? "border-[#164e87] bg-[#164e87] text-white"
                            : "border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100"
                        }`}
                      >
                        English (Default)
                      </button>
                      <button
                        type="button"
                        onClick={() => setLang("zh")}
                        className={`flex-1 rounded-xl border px-4 py-2 text-sm font-bold transition ${
                          lang === "zh"
                            ? "border-[#164e87] bg-[#164e87] text-white"
                            : "border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100"
                        }`}
                      >
                        简体中文 (Chinese)
                      </button>
                    </div>
                  </section>

                  <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                    <h2 className="text-base font-bold text-slate-900">
                      {t.settings.cityTitle}
                    </h2>
                    <p className="mt-1 text-xs text-slate-600">
                      {t.settings.cityDesc}
                    </p>

                    <dl className="mt-4 grid grid-cols-2 gap-3 text-xs">
                      <div className="rounded-xl bg-slate-50 p-3">
                        <dt className="text-slate-600">{t.settings.cityId}</dt>
                        <dd className="mt-1 font-mono font-bold text-slate-900">
                          {cityConfig.profile.id} ({cityName})
                        </dd>
                      </div>
                      <div className="rounded-xl bg-slate-50 p-3">
                        <dt className="text-slate-600">
                          {t.settings.timezone}
                        </dt>
                        <dd className="mt-1 font-mono font-bold text-slate-900">
                          {cityConfig.profile.timezone}
                        </dd>
                      </div>
                      <div className="rounded-xl bg-slate-50 p-3">
                        <dt className="text-slate-600">
                          {t.settings.riskZonesCount}
                        </dt>
                        <dd className="mt-1 font-mono font-bold text-slate-900 tabular-nums">
                          {cityConfig.risk_zones.features.length}
                        </dd>
                      </div>
                      <div className="rounded-xl bg-slate-50 p-3">
                        <dt className="text-slate-600">
                          {t.settings.geeStatus}
                        </dt>
                        <dd className="mt-1 font-semibold text-slate-800">
                          {cityConfig.gee_enabled
                            ? "Enabled"
                            : t.settings.geeDisabled}
                        </dd>
                      </div>
                    </dl>

                    <div className="mt-4 rounded-xl bg-slate-50 p-3">
                      <div className="text-xs font-bold text-slate-900">
                        {t.citizen.hotlinesTitle}
                      </div>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {cityConfig.profile.emergency_hotlines.map((h) => (
                          <span
                            key={h.number}
                            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-800"
                          >
                            {lang === "zh" ? h.label_zh : h.label_en}:{" "}
                            <strong className="font-mono text-[#c82333]">
                              {h.number}
                            </strong>
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="mt-4 flex items-center justify-between border-t border-slate-200 pt-4">
                      <span className="text-xs font-bold text-slate-900">
                        {t.settings.demoToolsTitle}
                      </span>
                      <button
                        type="button"
                        disabled={resettingDemo}
                        onClick={handleResetDemo}
                        className="flex items-center gap-2 rounded-xl bg-[#c82333] px-3.5 py-2 text-xs font-bold text-white hover:bg-red-800 disabled:opacity-60"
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

          {/* Layer 2 Dedicated Bottom Work-Order Partition (Field Collaborator Only) */}
          {!isGov && activeModule === "incidents" && (
            <FieldWorkOrderDock
              role={(role === "rescue_unit" ? "rescue_unit" : "field_verifier") as FieldRole}
              cityConfig={cityConfig}
              pois={pois}
              advisories={advisories}
              selectedPoiId={selectedPoi?.id ?? null}
              geofenceZoneId={geofenceZoneId}
              expanded={dockExpanded}
              onExpandedChange={(v) => {
                setDockExpanded(v);
                if (v) setDetailOpen(false);
              }}
              onSelectPoi={handleSelectPoi}
              onReviewAction={handleReviewAction}
              onRetriage={handleRetriage}
              onFocusZone={(zoneId) => {
                setFocusZoneId(zoneId);
              }}
              onDraftAdvisory={handleDraftAdvisory}
              onCreateAdvisory={handleCreateAdvisory}
            />
          )}
        </div>

        {/* Right-Edge Vertical Module Rail (Unified White BIPAD/Teal Rail across ALL Modules) */}
        <aside className="z-30 flex shrink-0 items-center justify-around border-t border-slate-200 bg-white px-1 py-1.5 text-slate-700 md:w-[68px] md:flex-col md:justify-start md:border-l md:border-t-0 md:py-3">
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
                      ? railActiveCls
                      : "text-slate-700 hover:bg-slate-100 hover:text-slate-900"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  <span className="truncate">{item.label}</span>
                  {"badge" in item && item.badge > 0 && (
                    <span
                      className={`absolute right-1.5 top-1 rounded-full px-1.5 py-0 text-[11px] font-bold tabular-nums ${
                        active
                          ? "bg-white text-slate-900"
                          : isGov
                          ? "bg-[#c82333] text-white"
                          : "bg-[#0e7490] text-white"
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </aside>
      </div>

      {/* Toast Notification */}
      {toast && (
        <div
          className={`pointer-events-none fixed z-50 max-w-[min(440px,calc(100vw-32px))] truncate rounded-xl bg-slate-900 px-4 py-2 text-xs font-medium text-white shadow-2xl ${
            activeModule === "ibf"
              ? "right-3 top-14 md:right-[132px]"
              : !isGov && activeModule === "incidents"
              ? detailOpen
                ? "bottom-[120px] left-4"
                : `${dockExpanded ? "bottom-[360px]" : "bottom-[58px]"} left-1/2 -translate-x-1/2`
              : "bottom-5 left-1/2 -translate-x-1/2"
          }`}
        >
          {toast}
        </div>
      )}

      {/* Report Modal */}
      {(reportOpen || pickingMode) && (
        <CitizenReportModal
          profile={cityConfig.profile}
          coords={fallbackCoords}
          userLocation={userLocation}
          hidden={pickingMode}
          theme="light"
          onRequestMapPick={() => {
            setReportOpen(false);
            setPickingMode(true);
          }}
          onUpdateCoords={(coords) => setPickedCoords(coords)}
          onClose={() => {
            setReportOpen(false);
            setPickingMode(false);
          }}
          onCreated={async (created) => {
            setReportOpen(false);
            setPois((prev) =>
              created.clustered_into_existing
                ? prev.some((p) => p.id === created.id)
                  ? prev.map((p) => (p.id === created.id ? created : p))
                  : [created, ...prev]
                : [created, ...prev]
            );
            setSelectedPoiId(created.id);
            setDetailOpen(true);
            const logs = await api.listAuditLogs();
            setAuditLogs(logs);
            showToast(
              created.clustered_into_existing
                ? t.v02.clusteredSuccessToast
                : t.reportModal.successTitle
            );
            handleSwitchModule("incidents");
          }}
          onQueuedOffline={() => {
            setReportOpen(false);
            setOfflineQueueCount(getOfflineQueue().length);
            showToast(t.v02.offlineQueuedToast);
          }}
        />
      )}
    </div>
  );
}
