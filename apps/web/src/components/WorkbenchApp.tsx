"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  CloudRain,
  Droplets,
  Globe,
  History,
  Layers,
  MapPin,
  Plus,
  RefreshCw,
  Settings as SettingsIcon,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  ThumbsUp,
  Truck,
  XCircle,
} from "lucide-react";
import { useI18n } from "@/i18n/context";
import { api, resolveAssetUrl } from "@/lib/api";
import type {
  AISettings,
  AITestResult,
  AuditLogItem,
  CityConfigResponse,
  HazardPOI,
  POIStatus,
  WeatherResponse,
} from "@/lib/types";
import { CitizenReportModal } from "./CitizenReportModal";
import { FloodMap } from "./FloodMap";

type MainTab = "citizen" | "workbench" | "settings";
type WorkbenchRole = "field_verifier" | "rescue_unit" | "command_admin";

const STATUS_BADGE: Record<POIStatus, string> = {
  pending_review: "bg-amber-100 text-amber-800 border-amber-200",
  verified: "bg-rose-100 text-rose-800 border-rose-200",
  responding: "bg-sky-100 text-sky-800 border-sky-200",
  resolved: "bg-emerald-100 text-emerald-800 border-emerald-200",
  rejected: "bg-slate-100 text-slate-600 border-slate-200",
};

const WEATHER_BADGE: Record<string, string> = {
  normal: "bg-emerald-500/20 text-emerald-200 border-emerald-400/30",
  watch: "bg-amber-500/20 text-amber-200 border-amber-400/30",
  warning: "bg-orange-500/25 text-orange-100 border-orange-400/40",
  emergency: "bg-rose-500/30 text-rose-100 border-rose-400/50",
};

export function WorkbenchApp() {
  const { lang, setLang, t } = useI18n();

  const [activeTab, setActiveTab] = useState<MainTab>("citizen");
  const [cityConfig, setCityConfig] = useState<CityConfigResponse | null>(null);
  const [weather, setWeather] = useState<WeatherResponse | null>(null);
  const [pois, setPois] = useState<HazardPOI[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [aiSettings, setAiSettings] = useState<AISettings | null>(null);

  const [selectedPoiId, setSelectedPoiId] = useState<string | null>(null);
  const [showRiskZones, setShowRiskZones] = useState(true);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Citizen reporting modal & map-pick state
  const [reportOpen, setReportOpen] = useState(false);
  const [pickingMode, setPickingMode] = useState(false);
  const [pickedCoords, setPickedCoords] = useState<{
    lat: number;
    lng: number;
  } | null>(null);

  // Workbench state
  const [role, setRole] = useState<WorkbenchRole>("command_admin");
  const [workbenchSubtab, setWorkbenchSubtab] = useState<"queue" | "audit">("queue");
  const [assignedUnitInput, setAssignedUnitInput] = useState("");
  const [moderatorNoteInput, setModeratorNoteInput] = useState("");
  const [retriaging, setRetriaging] = useState(false);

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
      const [cfg, wx, allPois, logs, aiCfg] = await Promise.all([
        api.getCityConfig(),
        api.getWeather(),
        api.listPois("workbench"),
        api.listAuditLogs(),
        api.getAiSettings(),
      ]);
      setCityConfig(cfg);
      setWeather(wx);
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
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : "Failed to connect to backend API."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const citizenVisiblePois = useMemo(
    () =>
      pois.filter((p) =>
        ["verified", "responding", "resolved"].includes(p.status)
      ),
    [pois]
  );

  const displayedPois =
    activeTab === "citizen" ? citizenVisiblePois : pois;

  const selectedPoi = useMemo(() => {
    const found = displayedPois.find((p) => p.id === selectedPoiId);
    return found ?? displayedPois[0] ?? null;
  }, [displayedPois, selectedPoiId]);

  const handleSelectPoi = useCallback((poi: HazardPOI) => {
    setSelectedPoiId(poi.id);
    setAssignedUnitInput(poi.assigned_unit || "");
  }, []);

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
        `AI Triage updated (${updated.verification?.provider}/${updated.verification?.model})`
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
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-slate-600">
        <div className="flex items-center gap-2 text-sm font-medium">
          <RefreshCw className="h-4 w-4 animate-spin text-sky-600" />
          <span>Loading Antiflood Workbench...</span>
        </div>
      </div>
    );
  }

  if (loadError || !cityConfig) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <div className="max-w-md rounded-2xl border border-rose-200 bg-white p-6 shadow-sm">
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
            className="mt-4 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  const cityName =
    lang === "zh"
      ? cityConfig.profile.name.zh
      : cityConfig.profile.name.en;

  const fallbackCoords = pickedCoords ?? {
    lat: cityConfig.profile.map.center[1],
    lng: cityConfig.profile.map.center[0],
  };

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      {/* Top Command Header */}
      <header className="sticky top-0 z-30 border-b border-slate-800 bg-slate-900 text-white">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-500/20 text-sky-400 ring-1 ring-sky-400/30">
              <Droplets className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold tracking-tight sm:text-base">
                  {t.appName}
                </span>
                <span className="rounded-full bg-slate-800 px-2.5 py-0.5 text-xs font-medium text-sky-300 ring-1 ring-slate-700">
                  {cityName}
                </span>
              </div>
              <p className="hidden text-xs text-slate-400 sm:block">
                {t.appTagline}
              </p>
            </div>
          </div>

          {/* Navigation Tabs */}
          <nav className="flex items-center gap-1 rounded-xl bg-slate-800/90 p-1">
            <button
              type="button"
              onClick={() => setActiveTab("citizen")}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition sm:text-sm ${
                activeTab === "citizen"
                  ? "bg-sky-600 text-white shadow-xs"
                  : "text-slate-300 hover:text-white"
              }`}
            >
              {t.tabs.citizen}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("workbench")}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition sm:text-sm ${
                activeTab === "workbench"
                  ? "bg-sky-600 text-white shadow-xs"
                  : "text-slate-300 hover:text-white"
              }`}
            >
              <span>{t.tabs.workbench}</span>
              <span className="rounded-full bg-amber-500/25 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200">
                {pois.filter((p) => p.status === "pending_review").length}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("settings")}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition sm:text-sm ${
                activeTab === "settings"
                  ? "bg-sky-600 text-white shadow-xs"
                  : "text-slate-300 hover:text-white"
              }`}
            >
              <SettingsIcon className="h-3.5 w-3.5" />
              <span>{t.tabs.settings}</span>
            </button>
          </nav>

          {/* Weather Pill + Quick Language Switch */}
          <div className="flex items-center gap-2">
            {weather && (
              <div
                className={`flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-medium ${
                  WEATHER_BADGE[weather.alert_tier] || WEATHER_BADGE.normal
                }`}
              >
                <CloudRain className="h-3.5 w-3.5" />
                <span>
                  {weather.offline_fallback
                    ? t.weather.offline
                    : `${t.weather.live}: ${weather.current_precipitation_mm} mm/h`}
                </span>
                <span className="hidden opacity-75 md:inline">
                  ({t.weather.tiers[weather.alert_tier]})
                </span>
              </div>
            )}

            <button
              type="button"
              onClick={() => setLang(lang === "en" ? "zh" : "en")}
              className="flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700"
              title="Switch English / 简体中文"
            >
              <Globe className="h-3.5 w-3.5 text-sky-400" />
              <span>{lang === "en" ? "EN → 中文" : "中文 → EN"}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-medium text-white shadow-lg ring-1 ring-slate-700">
          {toast}
        </div>
      )}

      {/* Main Content */}
      <main className="mx-auto flex w-full max-w-[1600px] flex-1 flex-col p-4">
        {activeTab === "settings" ? (
          <div className="grid gap-6 lg:grid-cols-2">
            {/* Language + AI Provider Card */}
            <div className="space-y-6">
              <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
                <h2 className="text-base font-semibold text-slate-900">
                  {t.settings.languageTitle}
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  {t.settings.languageDesc}
                </p>
                <div className="mt-4 flex gap-3">
                  <button
                    type="button"
                    onClick={() => setLang("en")}
                    className={`flex-1 rounded-xl border px-4 py-2.5 text-sm font-medium transition ${
                      lang === "en"
                        ? "border-sky-600 bg-sky-50 text-sky-900"
                        : "border-slate-200 text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    English (Default)
                  </button>
                  <button
                    type="button"
                    onClick={() => setLang("zh")}
                    className={`flex-1 rounded-xl border px-4 py-2.5 text-sm font-medium transition ${
                      lang === "zh"
                        ? "border-sky-600 bg-sky-50 text-sky-900"
                        : "border-slate-200 text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    简体中文 (Chinese)
                  </button>
                </div>
              </section>

              <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
                <div className="flex items-center gap-2">
                  <Bot className="h-5 w-5 text-sky-600" />
                  <h2 className="text-base font-semibold text-slate-900">
                    {t.settings.aiTitle}
                  </h2>
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  {t.settings.aiDesc}
                </p>

                {aiSettings && (
                  <form onSubmit={handleSaveAi} className="mt-4 space-y-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-700">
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
                                  ? "border-sky-600 bg-sky-600 text-white"
                                  : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                              }`}
                            >
                              {preset.label}
                            </button>
                          )
                        )}
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700">
                        {t.settings.baseUrlLabel}
                      </label>
                      <input
                        type="text"
                        value={aiForm.base_url}
                        onChange={(e) =>
                          setAiForm((p) => ({ ...p, base_url: e.target.value }))
                        }
                        disabled={aiForm.provider === "rule-only"}
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 disabled:bg-slate-100"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700">
                        {t.settings.modelLabel}
                      </label>
                      <input
                        type="text"
                        value={aiForm.model}
                        onChange={(e) =>
                          setAiForm((p) => ({ ...p, model: e.target.value }))
                        }
                        disabled={aiForm.provider === "rule-only"}
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 disabled:bg-slate-100"
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between">
                        <label className="block text-xs font-medium text-slate-700">
                          {t.settings.apiKeyLabel}
                        </label>
                        <span
                          className={`text-[11px] font-medium ${
                            aiSettings.api_key_configured
                              ? "text-emerald-700"
                              : "text-amber-700"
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
                          setAiForm((p) => ({ ...p, api_key: e.target.value }))
                        }
                        placeholder={t.settings.apiKeyPlaceholder}
                        disabled={aiForm.provider === "rule-only"}
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 disabled:bg-slate-100"
                      />
                    </div>

                    <label className="flex items-center gap-2 text-xs text-slate-700">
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
                        className="h-4 w-4 rounded border-slate-300 text-sky-600"
                      />
                      <span>{t.settings.visionLabel}</span>
                    </label>

                    <div className="flex flex-wrap gap-3 pt-1">
                      <button
                        type="submit"
                        disabled={savingAi}
                        className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                      >
                        {savingAi ? t.settings.saving : t.settings.saveAiBtn}
                      </button>
                      <button
                        type="button"
                        disabled={testingAi}
                        onClick={handleTestAi}
                        className="rounded-lg border border-sky-600 px-4 py-2 text-xs font-semibold text-sky-700 hover:bg-sky-50 disabled:opacity-60"
                      >
                        {testingAi ? t.settings.testing : t.settings.testAiBtn}
                      </button>
                    </div>

                    {aiTestResult && (
                      <div
                        className={`rounded-xl border px-3.5 py-2.5 text-xs ${
                          aiTestResult.ok
                            ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                            : "border-rose-200 bg-rose-50 text-rose-900"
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
            </div>

            {/* Active City Profile & Sandbox Controls */}
            <div className="space-y-6">
              <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
                <h2 className="text-base font-semibold text-slate-900">
                  {t.settings.cityTitle}
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  {t.settings.cityDesc}
                </p>

                <dl className="mt-4 grid grid-cols-2 gap-3 text-xs">
                  <div className="rounded-xl bg-slate-50 p-3">
                    <dt className="text-slate-500">{t.settings.cityId}</dt>
                    <dd className="mt-1 font-mono font-semibold text-slate-900">
                      {cityConfig.profile.id} ({cityName})
                    </dd>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-3">
                    <dt className="text-slate-500">{t.settings.timezone}</dt>
                    <dd className="mt-1 font-mono font-semibold text-slate-900">
                      {cityConfig.profile.timezone}
                    </dd>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-3">
                    <dt className="text-slate-500">
                      {t.settings.riskZonesCount}
                    </dt>
                    <dd className="mt-1 font-semibold text-slate-900">
                      {cityConfig.risk_zones.features.length}
                    </dd>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-3">
                    <dt className="text-slate-500">{t.settings.geeStatus}</dt>
                    <dd className="mt-1 font-medium text-slate-700">
                      {cityConfig.gee_enabled
                        ? "Enabled"
                        : t.settings.geeDisabled}
                    </dd>
                  </div>
                </dl>

                <div className="mt-4 rounded-xl border border-slate-200 p-3">
                  <div className="text-xs font-semibold text-slate-700">
                    {t.citizen.hotlinesTitle}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {cityConfig.profile.emergency_hotlines.map((h) => (
                      <span
                        key={h.number}
                        className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-800"
                      >
                        {lang === "zh" ? h.label_zh : h.label_en}:{" "}
                        <strong className="font-mono">{h.number}</strong>
                      </span>
                    ))}
                  </div>
                </div>
              </section>

              <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
                <h2 className="text-base font-semibold text-slate-900">
                  {t.settings.demoToolsTitle}
                </h2>
                <button
                  type="button"
                  disabled={resettingDemo}
                  onClick={handleResetDemo}
                  className="mt-3 flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60"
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
              </section>
            </div>
          </div>
        ) : (
          /* Citizen Map OR Command Workbench Split View */
          <div className="grid flex-1 gap-4 lg:grid-cols-12">
            {/* Map Panel */}
            <div className="relative flex min-h-[440px] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs lg:col-span-7 lg:min-h-[680px]">
              {/* Map Floating Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-white/95 px-4 py-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowRiskZones((v) => !v)}
                    className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                      showRiskZones
                        ? "border-rose-200 bg-rose-50 text-rose-800"
                        : "border-slate-200 bg-white text-slate-600"
                    }`}
                  >
                    <Layers className="h-3.5 w-3.5" />
                    <span>{t.citizen.riskLayerToggle}</span>
                  </button>

                  {activeTab === "workbench" && (
                    <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs">
                      <span className="text-slate-500">
                        {t.workbench.roleLabel}:
                      </span>
                      <select
                        value={role}
                        onChange={(e) =>
                          setRole(e.target.value as WorkbenchRole)
                        }
                        className="bg-transparent font-semibold text-slate-800 focus:outline-none"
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
                </div>

                <div className="flex items-center gap-2">
                  {pickingMode ? (
                    <button
                      type="button"
                      onClick={() => {
                        setPickingMode(false);
                        setReportOpen(true);
                      }}
                      className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      {t.citizen.cancelPick}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setReportOpen(true)}
                      className="flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-sky-700"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>{t.citizen.reportBtn}</span>
                    </button>
                  )}
                </div>
              </div>

              {pickingMode && (
                <div className="bg-sky-600 px-4 py-2 text-center text-xs font-medium text-white">
                  {t.citizen.pickingHint}
                </div>
              )}

              <div className="relative flex-1 p-2">
                <FloodMap
                  cityConfig={cityConfig}
                  pois={displayedPois}
                  selectedPoiId={selectedPoi?.id ?? null}
                  onSelectPoi={handleSelectPoi}
                  showRiskZones={showRiskZones}
                  pickingMode={pickingMode}
                  pickedCoords={pickedCoords}
                  onPickCoords={(coords) => {
                    setPickedCoords(coords);
                    setPickingMode(false);
                    setReportOpen(true);
                  }}
                />
              </div>

              {/* Compact Legend Footer */}
              <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 bg-slate-50 px-4 py-2 text-[11px] text-slate-600">
                {(
                  [
                    ["verified", "#dc2626"],
                    ["responding", "#2563eb"],
                    ["pending_review", "#f59e0b"],
                    ["resolved", "#16a34a"],
                  ] as const
                )
                  .filter(
                    ([status]) =>
                      activeTab === "workbench" || status !== "pending_review"
                  )
                  .map(([status, hex]) => (
                    <span key={status} className="flex items-center gap-1.5">
                      <span
                        className="inline-block h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: hex }}
                      />
                      <span>{t.status[status]}</span>
                    </span>
                  ))}
              </div>
            </div>

            {/* Right Sidebar */}
            <div className="flex flex-col gap-4 lg:col-span-5">
              {activeTab === "citizen" ? (
                <>
                  {/* Citizen List */}
                  <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
                    <div className="flex items-center justify-between">
                      <h2 className="text-sm font-semibold text-slate-900">
                        {t.citizen.verifiedListTitle}
                      </h2>
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                        {citizenVisiblePois.length}
                      </span>
                    </div>

                    <div className="mt-3 max-h-[230px] space-y-2 overflow-y-auto pr-1">
                      {citizenVisiblePois.length === 0 ? (
                        <p className="py-6 text-center text-xs text-slate-400">
                          {t.citizen.noPublicPois}
                        </p>
                      ) : (
                        citizenVisiblePois.map((poi) => (
                          <button
                            key={poi.id}
                            type="button"
                            onClick={() => handleSelectPoi(poi)}
                            className={`w-full rounded-xl border p-3 text-left transition ${
                              selectedPoi?.id === poi.id
                                ? "border-sky-500 bg-sky-50/70"
                                : "border-slate-200 bg-white hover:bg-slate-50"
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <span className="text-xs font-semibold text-slate-900">
                                {poi.title}
                              </span>
                              <span
                                className={`shrink-0 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${
                                  STATUS_BADGE[poi.status]
                                }`}
                              >
                                {t.status[poi.status]}
                              </span>
                            </div>
                            <div className="mt-1.5 flex items-center gap-3 text-[11px] text-slate-500">
                              <span>
                                {t.citizen.depthLabel}:{" "}
                                {poi.verification?.estimated_depth_cm ??
                                  poi.reported_depth_cm}{" "}
                                cm
                              </span>
                              <span>
                                {t.citizen.confirmedCount}: {poi.confirm_count}
                              </span>
                              <span>
                                {t.citizen.recededCount}: {poi.receded_count}
                              </span>
                            </div>
                          </button>
                        ))
                      )}
                    </div>
                  </section>

                  {/* Selected POI Public Detail + Corroboration */}
                  {selectedPoi && (
                    <section className="flex-1 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h3 className="text-sm font-semibold text-slate-900">
                            {selectedPoi.title}
                          </h3>
                          <p className="mt-1 text-xs text-slate-600">
                            {selectedPoi.description || "—"}
                          </p>
                        </div>
                        <span
                          className={`shrink-0 rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                            STATUS_BADGE[selectedPoi.status]
                          }`}
                        >
                          {t.status[selectedPoi.status]}
                        </span>
                      </div>

                      {selectedPoi.photo_url && (
                        <img
                          src={resolveAssetUrl(selectedPoi.photo_url) ?? ""}
                          alt={selectedPoi.title}
                          className="mt-3 max-h-44 w-full rounded-xl border border-slate-200 object-cover"
                        />
                      )}

                      {selectedPoi.verification && (
                        <div className="mt-3 rounded-xl border border-sky-100 bg-sky-50/70 p-3">
                          <div className="flex items-center gap-1.5 text-xs font-semibold text-sky-900">
                            <Sparkles className="h-3.5 w-3.5 text-sky-600" />
                            <span>{t.citizen.aiAdviceTitle}</span>
                          </div>
                          <p className="mt-1.5 text-xs leading-relaxed text-slate-700">
                            {lang === "zh"
                              ? selectedPoi.verification.summary_zh
                              : selectedPoi.verification.summary_en}
                          </p>
                          <p className="mt-1.5 text-xs font-medium text-sky-900">
                            {lang === "zh"
                              ? selectedPoi.verification.recommended_action_zh
                              : selectedPoi.verification.recommended_action_en}
                          </p>
                        </div>
                      )}

                      <div className="mt-4 flex gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            handleCorroborate(selectedPoi.id, "confirm")
                          }
                          className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800 hover:bg-rose-100"
                        >
                          <ThumbsUp className="h-3.5 w-3.5" />
                          <span>
                            {t.citizen.confirmBtn} ({selectedPoi.confirm_count})
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handleCorroborate(selectedPoi.id, "receded")
                          }
                          className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>
                            {t.citizen.recededBtn} ({selectedPoi.receded_count})
                          </span>
                        </button>
                      </div>
                    </section>
                  )}
                </>
              ) : (
                /* Command Workbench Sidebar */
                <div className="flex flex-1 flex-col gap-4">
                  <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
                    <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => setWorkbenchSubtab("queue")}
                          className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                            workbenchSubtab === "queue"
                              ? "bg-slate-900 text-white"
                              : "bg-slate-100 text-slate-600"
                          }`}
                        >
                          {t.workbench.queueTab} ({pois.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setWorkbenchSubtab("audit")}
                          className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold ${
                            workbenchSubtab === "audit"
                              ? "bg-slate-900 text-white"
                              : "bg-slate-100 text-slate-600"
                          }`}
                        >
                          <History className="h-3 w-3" />
                          <span>{t.workbench.auditTab}</span>
                        </button>
                      </div>
                    </div>

                    {workbenchSubtab === "queue" ? (
                      <div className="mt-3 max-h-[200px] space-y-2 overflow-y-auto pr-1">
                        {pois.map((poi) => (
                          <button
                            key={poi.id}
                            type="button"
                            onClick={() => handleSelectPoi(poi)}
                            className={`w-full rounded-xl border p-2.5 text-left transition ${
                              selectedPoi?.id === poi.id
                                ? "border-sky-600 bg-sky-50/70"
                                : "border-slate-200 hover:bg-slate-50"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate text-xs font-semibold text-slate-900">
                                {poi.title}
                              </span>
                              <span
                                className={`shrink-0 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${
                                  STATUS_BADGE[poi.status]
                                }`}
                              >
                                {t.status[poi.status]}
                              </span>
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                              <span className="font-mono font-semibold text-slate-700">
                                P{poi.priority_score}
                              </span>
                              {poi.risk_zone_id && (
                                <span className="rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-medium text-rose-700">
                                  {lang === "zh"
                                    ? poi.risk_zone_name_zh
                                    : poi.risk_zone_name_en}
                                </span>
                              )}
                              <span>
                                {poi.reported_depth_cm} cm · {poi.reporter_name}
                              </span>
                            </div>
                          </button>
                        ))}
                      </div>
                    ) : (
                      <div className="mt-3 max-h-[540px] space-y-2 overflow-y-auto pr-1">
                        {auditLogs.length === 0 ? (
                          <p className="py-8 text-center text-xs text-slate-400">
                            {t.workbench.auditEmpty}
                          </p>
                        ) : (
                          auditLogs.map((log) => (
                            <div
                              key={log.id}
                              className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-xs"
                            >
                              <div className="flex items-center justify-between font-semibold text-slate-800">
                                <span>
                                  {log.actor_name} ({log.actor_role})
                                </span>
                                <span className="font-mono text-[10px] text-slate-500">
                                  {new Date(log.created_at).toLocaleTimeString()}
                                </span>
                              </div>
                              {log.poi_title && (
                                <div className="mt-0.5 text-[11px] font-medium text-sky-800">
                                  {log.poi_title}
                                </div>
                              )}
                              <div className="mt-0.5 text-[11px] text-slate-600">
                                {log.note}
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    )}
                  </div>

                  {/* AI Triage & Review Action Card */}
                  {workbenchSubtab === "queue" && selectedPoi && (
                    <section className="flex-1 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-1.5 text-xs font-semibold text-sky-700">
                            <ShieldAlert className="h-4 w-4" />
                            <span>{t.workbench.aiCardTitle}</span>
                          </div>
                          <h3 className="mt-1 text-sm font-semibold text-slate-900">
                            {selectedPoi.title}
                          </h3>
                        </div>
                        <button
                          type="button"
                          disabled={retriaging}
                          onClick={() => handleRetriage(selectedPoi.id)}
                          className="flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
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

                      {selectedPoi.photo_url && (
                        <img
                          src={resolveAssetUrl(selectedPoi.photo_url) ?? ""}
                          alt={selectedPoi.title}
                          className="mt-3 max-h-40 w-full rounded-xl border border-slate-200 object-cover"
                        />
                      )}

                      {selectedPoi.verification && (
                        <div className="mt-3 space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
                          <div className="grid grid-cols-3 gap-2">
                            <div className="rounded-lg bg-white p-2 ring-1 ring-slate-200/70">
                              <div className="text-[10px] text-slate-500">
                                {t.workbench.credibility}
                              </div>
                              <div className="mt-0.5 text-sm font-bold text-slate-900">
                                {selectedPoi.verification.credibility_score}/100
                              </div>
                            </div>
                            <div className="rounded-lg bg-white p-2 ring-1 ring-slate-200/70">
                              <div className="text-[10px] text-slate-500">
                                {t.workbench.priorityBoost}
                              </div>
                              <div className="mt-0.5 text-sm font-bold text-rose-700">
                                +{selectedPoi.verification.risk_boost}
                              </div>
                            </div>
                            <div className="rounded-lg bg-white p-2 ring-1 ring-slate-200/70">
                              <div className="text-[10px] text-slate-500">
                                {t.workbench.rainfallAtPin}
                              </div>
                              <div className="mt-0.5 text-sm font-bold text-sky-700">
                                {selectedPoi.verification.weather_precipitation_mm.toFixed(
                                  1
                                )}{" "}
                                mm
                              </div>
                            </div>
                          </div>

                          {/* Forensics Signals */}
                          <div className="flex flex-wrap gap-1.5">
                            <span className="rounded-md bg-white px-2 py-0.5 text-[10px] font-medium text-slate-700 ring-1 ring-slate-200">
                              {selectedPoi.verification.provider} /{" "}
                              {selectedPoi.verification.model}
                            </span>
                            <span className="rounded-md bg-white px-2 py-0.5 text-[10px] font-medium text-slate-700 ring-1 ring-slate-200">
                              {selectedPoi.verification.used_vision
                                ? t.workbench.visionUsed
                                : t.workbench.textForensicsMode}
                            </span>
                            <span className="rounded-md bg-white px-2 py-0.5 text-[10px] font-medium text-slate-600 ring-1 ring-slate-200">
                              {selectedPoi.verification.exif_present
                                ? t.workbench.exifPresent
                                : t.workbench.exifMissing}
                            </span>
                            {selectedPoi.verification.duplicate_detected ? (
                              <span className="rounded-md bg-rose-100 px-2 py-0.5 text-[10px] font-semibold text-rose-800">
                                {t.workbench.duplicateAlert}
                              </span>
                            ) : (
                              <span className="rounded-md bg-emerald-100 px-2 py-0.5 text-[10px] font-medium text-emerald-800">
                                {t.workbench.uniqueImage}
                              </span>
                            )}
                          </div>

                          <p className="leading-relaxed text-slate-700">
                            {lang === "zh"
                              ? selectedPoi.verification.summary_zh
                              : selectedPoi.verification.summary_en}
                          </p>
                          <p className="font-medium text-sky-900">
                            {lang === "zh"
                              ? selectedPoi.verification.recommended_action_zh
                              : selectedPoi.verification.recommended_action_en}
                          </p>

                          {selectedPoi.verification.fallback_reason && (
                            <p className="rounded-lg bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-800">
                              {t.workbench.fallbackNotice}:{" "}
                              {selectedPoi.verification.fallback_reason}
                            </p>
                          )}
                        </div>
                      )}

                      {/* Dispatch & Review Controls */}
                      <div className="mt-3 space-y-2.5">
                        <input
                          type="text"
                          value={assignedUnitInput}
                          onChange={(e) => setAssignedUnitInput(e.target.value)}
                          placeholder={t.workbench.assignedUnitPlaceholder}
                          className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-900 focus:border-sky-500 focus:outline-none"
                        />
                        <input
                          type="text"
                          value={moderatorNoteInput}
                          onChange={(e) =>
                            setModeratorNoteInput(e.target.value)
                          }
                          placeholder={t.workbench.moderatorNotePlaceholder}
                          className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-900 focus:border-sky-500 focus:outline-none"
                        />

                        <div className="grid grid-cols-2 gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() =>
                              handleReviewAction(selectedPoi, "verified")
                            }
                            className="flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                          >
                            <ShieldCheck className="h-3.5 w-3.5" />
                            <span>{t.workbench.actions.approve}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleReviewAction(selectedPoi, "responding")
                            }
                            className="flex items-center justify-center gap-1.5 rounded-lg bg-sky-600 px-3 py-2 text-xs font-semibold text-white hover:bg-sky-700"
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
                            className="flex items-center justify-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800 hover:bg-rose-100"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            <span>{t.workbench.actions.reject}</span>
                          </button>
                        </div>
                      </div>
                    </section>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </main>

      {/* Citizen Report Modal */}
      {reportOpen && (
        <CitizenReportModal
          profile={cityConfig.profile}
          coords={fallbackCoords}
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
            const logs = await api.listAuditLogs();
            setAuditLogs(logs);
            showToast(t.reportModal.successTitle);
            setActiveTab("workbench");
          }}
        />
      )}
    </div>
  );
}
