"use client";

import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Droplets,
  LifeBuoy,
  MapPin,
  Megaphone,
  PhoneCall,
  Radio,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Siren,
  Sparkles,
  XCircle,
} from "lucide-react";
import { useI18n } from "@/i18n/context";
import { en as enDict } from "@/i18n/en";
import { zh as zhDict } from "@/i18n/zh";
import { getAdvisoryUnit, getPoiDesc, getPoiTitle, getPoiUnit } from "@/lib/geo";
import type {
  AdvisoryAudience,
  AdvisoryDraftResponse,
  AdvisorySeverity,
  AdvisorySourceRole,
  CityConfigResponse,
  HazardPOI,
  POIStatus,
  ResidentAdvisory,
} from "@/lib/types";

export type FieldRole = "field_verifier" | "rescue_unit";
type VerifierTab =
  | "flagged"
  | "pending_screened"
  | "active"
  | "closed"
  | "all"
  | "broadcast";
type RescueTab = "dispatches" | "high_risk" | "advisories";

interface FieldWorkOrderDockProps {
  role: FieldRole;
  cityConfig: CityConfigResponse;
  pois: HazardPOI[];
  advisories: ResidentAdvisory[];
  selectedPoiId: string | null;
  geofenceZoneId?: string;
  expanded?: boolean;
  onExpandedChange?: (expanded: boolean) => void;
  onSelectPoi: (poi: HazardPOI) => void;
  onReviewAction: (
    poi: HazardPOI,
    nextStatus: POIStatus,
    overrideUnit?: string,
    note?: string
  ) => Promise<void>;
  onRetriage: (poiId: string) => Promise<void>;
  onFocusZone: (zoneId: string) => void;
  onDraftAdvisory: (payload: {
    zone_id: string | null;
    severity: AdvisorySeverity;
    source_role: AdvisorySourceRole;
    audience: AdvisoryAudience;
  }) => Promise<AdvisoryDraftResponse>;
  onCreateAdvisory: (payload: {
    zone_id: string | null;
    poi_id?: string | null;
    severity: AdvisorySeverity;
    title_en: string;
    title_zh: string;
    message_en: string;
    message_zh: string;
    source_role: AdvisorySourceRole;
    audience: AdvisoryAudience;
    issued_by_unit: string;
  }) => Promise<void>;
}

export function isAiSuspectPoi(poi: HazardPOI): boolean {
  const v = poi.verification;
  if (!v) return false;
  if (v.duplicate_detected) return true;
  if (
    v.authenticity_status === "duplicate_suspected" ||
    v.authenticity_status === "low_confidence" ||
    v.authenticity_status === "suspected_fake" ||
    v.authenticity_status === "needs_review"
  ) {
    return true;
  }
  return poi.status === "pending_review" && v.credibility_score < 70;
}

const VERDICT_BADGE_CLS: Record<string, string> = {
  duplicate_suspected: "bg-rose-100 text-[#991b1b]",
  low_confidence: "bg-rose-100 text-[#991b1b]",
  suspected_fake: "bg-rose-100 text-[#991b1b]",
  needs_review: "bg-amber-100 text-[#92400e]",
  likely_authentic: "bg-teal-100 text-[#0f5156]",
};

const SEVERITY_BADGE_CLS: Record<string, string> = {
  evacuate: "bg-rose-100 text-[#991b1b]",
  warning: "bg-amber-100 text-[#92400e]",
  detour: "bg-sky-100 text-[#0c4a6e]",
};

const SOURCE_BADGE_CLS: Record<string, string> = {
  governance: "bg-[#164e87] text-white",
  rescue_unit: "bg-[#0e7490] text-white",
  field_verifier: "bg-[#0c4a6e] text-white",
  ai_auto: "bg-amber-100 text-[#92400e]",
};

export function FieldWorkOrderDock({
  role,
  cityConfig,
  pois,
  advisories,
  selectedPoiId,
  geofenceZoneId = "",
  expanded: controlledExpanded,
  onExpandedChange,
  onSelectPoi,
  onReviewAction,
  onRetriage,
  onFocusZone,
  onDraftAdvisory,
  onCreateAdvisory,
}: FieldWorkOrderDockProps) {
  const { lang, t } = useI18n();
  const [internalExpanded, setInternalExpanded] = useState(true);
  const expanded = controlledExpanded ?? internalExpanded;
  const setExpanded = (val: boolean | ((prev: boolean) => boolean)) => {
    const next = typeof val === "function" ? val(expanded) : val;
    if (onExpandedChange) {
      onExpandedChange(next);
    } else {
      setInternalExpanded(next);
    }
  };
  const [verifierTab, setVerifierTab] = useState<VerifierTab>("flagged");
  const [rescueTab, setRescueTab] = useState<RescueTab>("dispatches");

  const [rescueTeamName, setRescueTeamName] = useState("");
  const [verifierUnitName, setVerifierUnitName] = useState("");
  const [advisoryZoneId, setAdvisoryZoneId] = useState<string>("");
  const [advisoryPoiId, setAdvisoryPoiId] = useState<string | null>(null);
  const [advisorySeverity, setAdvisorySeverity] =
    useState<AdvisorySeverity>("warning");
  const [titleEn, setTitleEn] = useState("");
  const [titleZh, setTitleZh] = useState("");
  const [messageEn, setMessageEn] = useState("");
  const [messageZh, setMessageZh] = useState("");
  const [draftingAdvisory, setDraftingAdvisory] = useState(false);
  const [sendingAdvisory, setSendingAdvisory] = useState(false);

  const scopedPois = useMemo(() => {
    if (!geofenceZoneId) return pois;
    return pois.filter(
      (p) =>
        p.risk_zone_id === geofenceZoneId ||
        Boolean(p.risk_zone_id?.startsWith(`${geofenceZoneId}-`))
    );
  }, [pois, geofenceZoneId]);

  // Verifier AI pre-screening buckets
  const verifierBuckets = useMemo(() => {
    const flagged = scopedPois.filter(
      (p) => isAiSuspectPoi(p) && p.status === "pending_review"
    );
    const pendingScreened = scopedPois.filter(
      (p) => p.status === "pending_review" && !isAiSuspectPoi(p)
    );
    const active = scopedPois.filter(
      (p) => p.status === "verified" || p.status === "responding"
    );
    const closed = scopedPois.filter(
      (p) => p.status === "resolved" || p.status === "rejected"
    );
    return { flagged, pendingScreened, active, closed };
  }, [scopedPois]);

  const verifierVisiblePois = useMemo(() => {
    switch (verifierTab) {
      case "flagged":
        return verifierBuckets.flagged;
      case "pending_screened":
        return verifierBuckets.pendingScreened;
      case "active":
        return verifierBuckets.active;
      case "closed":
        return verifierBuckets.closed;
      case "all":
        return scopedPois;
      default:
        return [];
    }
  }, [verifierTab, verifierBuckets, scopedPois]);

  // Rescue Unit active missions: SOS fast-track pinned first, then priority_score
  const rescueDispatches = useMemo(() => {
    return [...scopedPois]
      .filter((p) => p.status === "verified" || p.status === "responding")
      .sort((a, b) => {
        const aSos = a.report_track === "sos_emergency" ? 1 : 0;
        const bSos = b.report_track === "sos_emergency" ? 1 : 0;
        if (bSos !== aSos) return bSos - aSos;
        return b.priority_score - a.priority_score;
      });
  }, [scopedPois]);

  // High-risk zones extracted dynamically from cityConfig (zero city hardcoding)
  const highRiskZones = useMemo(() => {
    return cityConfig.risk_zones.features
      .filter((f) => {
        const zid = String(f.properties?.zone_id || "");
        if (
          geofenceZoneId &&
          zid !== geofenceZoneId &&
          !zid.startsWith(`${geofenceZoneId}-`)
        ) {
          return false;
        }
        const tier = f.properties?.risk_tier || f.properties?.risk_level;
        return tier === "very_high" || tier === "high";
      })
      .sort(
        (a, b) =>
          Number(b.properties?.priority_boost || 0) -
          Number(a.properties?.priority_boost || 0)
      );
  }, [cityConfig, geofenceZoneId]);

  const handleOpenNotifyForZone = (
    zoneId: string | null,
    subjectLabel: string,
    poiId: string | null = null,
    severity: AdvisorySeverity = "warning"
  ) => {
    setAdvisoryZoneId(zoneId || "");
    setAdvisoryPoiId(poiId);
    setAdvisorySeverity(severity);
    const useDetour = severity === "detour";
    setTitleEn(
      useDetour
        ? `${enDict.fieldDock.prefillTemplateTitle} ${subjectLabel}`
        : `[${enDict.fieldDock.severities[severity]}] ${subjectLabel}`
    );
    setTitleZh(
      useDetour
        ? `${zhDict.fieldDock.prefillTemplateTitleZh} ${subjectLabel}`
        : `【${zhDict.fieldDock.severities[severity]}】${subjectLabel}`
    );
    setMessageEn(
      useDetour
        ? enDict.fieldDock.prefillTemplateBody
        : severity === "evacuate"
        ? `High flood danger near ${subjectLabel}. Avoid underground garages/underpasses and relocate vehicles immediately.`
        : `Active flood warning in ${subjectLabel}. Expect deep street ponding; follow crew barriers and avoid low-lying lanes.`
    );
    setMessageZh(
      useDetour
        ? zhDict.fieldDock.prefillTemplateBodyZh
        : severity === "evacuate"
        ? `${subjectLabel} 内涝危险级别较高，请立即转移地下车库车辆，远离下穿通道与积水低洼区域。`
        : `${subjectLabel} 已发布强积水预警，请行人及车辆按现场指引绕行，切勿冒险涉水通行。`
    );
    setRescueTab("advisories");
    setExpanded(true);
  };

  const handleAiDraft = async (sourceRole: AdvisorySourceRole) => {
    setDraftingAdvisory(true);
    try {
      const draft = await onDraftAdvisory({
        zone_id: advisoryZoneId || null,
        severity: advisorySeverity,
        source_role: sourceRole,
        audience: "citizens_and_field",
      });
      setTitleEn(draft.title_en);
      setTitleZh(draft.title_zh);
      setMessageEn(draft.message_en);
      setMessageZh(draft.message_zh);
    } finally {
      setDraftingAdvisory(false);
    }
  };

  const handleSubmitAdvisory = async (
    e: React.FormEvent,
    sourceRole: AdvisorySourceRole
  ) => {
    e.preventDefault();
    const activeTitle = (lang === "zh" ? titleZh || titleEn : titleEn || titleZh).trim();
    const activeMsg = (
      lang === "zh" ? messageZh || messageEn : messageEn || messageZh
    ).trim();
    if (!activeTitle || !activeMsg) return;
    setSendingAdvisory(true);
    try {
      await onCreateAdvisory({
        zone_id: advisoryZoneId || null,
        poi_id: advisoryPoiId,
        severity: advisorySeverity,
        title_en: (titleEn || titleZh).trim(),
        title_zh: (titleZh || titleEn).trim(),
        message_en: (messageEn || messageZh).trim(),
        message_zh: (messageZh || messageEn).trim(),
        source_role: sourceRole,
        audience: "citizens_and_field",
        issued_by_unit:
          sourceRole === "field_verifier"
            ? verifierUnitName.trim() || t.v021.defaultVerifierUnit
            : rescueTeamName.trim() || t.v021.defaultRescueUnit,
      });
      setTitleEn("");
      setTitleZh("");
      setMessageEn("");
      setMessageZh("");
      setAdvisoryPoiId(null);
    } finally {
      setSendingAdvisory(false);
    }
  };

  const isVerifier = role === "field_verifier";

  return (
    <section
      className={`z-20 flex shrink-0 flex-col border-t border-slate-200 bg-[#f3f4f6] text-slate-900 shadow-[0_-8px_24px_rgba(12,74,110,0.08)] transition-all ${
        expanded ? "h-[332px] md:h-[348px]" : "h-[46px]"
      }`}
    >
      {/* Unified Light-Teal Work-Order Partition Header */}
      <div className="flex shrink-0 flex-nowrap items-center justify-between gap-2 bg-[#0c4a6e] px-3 py-2 text-white md:px-4">
        <div className="flex shrink-0 items-center gap-2">
          <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#0e7490]">
            {isVerifier ? (
              <ShieldAlert className="h-3.5 w-3.5 text-white" />
            ) : (
              <LifeBuoy className="h-3.5 w-3.5 text-white" />
            )}
          </div>
          <span
            title={isVerifier ? t.fieldDock.verifierTitle : t.fieldDock.rescueTitle}
            className="hidden truncate text-xs font-bold tracking-tight xl:inline xl:max-w-[190px]"
          >
            {isVerifier ? t.fieldDock.verifierTitle : t.fieldDock.rescueTitle}
          </span>
        </div>

        {/* Mode-specific Tabs inside Partition Bar (justify-start prevents left-edge scroll clipping) */}
        <div className="ml-auto flex min-w-0 flex-1 items-center justify-end gap-1.5">
        <div className="flex min-w-0 flex-nowrap items-center justify-start gap-1 overflow-x-auto">
          {isVerifier ? (
            <>
              {(
                [
                  [
                    "flagged",
                    t.fieldDock.aiTabs.flagged,
                    verifierBuckets.flagged.length,
                    true,
                  ],
                  [
                    "pending_screened",
                    t.fieldDock.aiTabs.pendingScreened,
                    verifierBuckets.pendingScreened.length,
                    false,
                  ],
                  [
                    "active",
                    t.fieldDock.aiTabs.active,
                    verifierBuckets.active.length,
                    false,
                  ],
                  [
                    "closed",
                    t.fieldDock.aiTabs.closed,
                    verifierBuckets.closed.length,
                    false,
                  ],
                  [
                    "all",
                    t.fieldDock.aiTabs.all,
                    scopedPois.length,
                    false,
                  ],
                  [
                    "broadcast",
                    t.fieldDock.verifierBroadcastTab,
                    advisories.length,
                    false,
                  ],
                ] as const
              ).map(([key, label, count, warn]) => {
                const active = verifierTab === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      setVerifierTab(key);
                      setExpanded(true);
                    }}
                    className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-1 text-[11px] font-semibold transition xl:px-2.5 ${
                      active
                        ? "bg-white text-[#0c4a6e] shadow-xs"
                        : "bg-[#083344] text-cyan-100 hover:bg-[#0e7490]"
                    }`}
                  >
                    <span>{label}</span>
                    <span
                      className={`rounded-full px-1.5 py-0 text-[11px] font-bold tabular-nums ${
                        active
                          ? warn && count > 0
                            ? "bg-rose-100 text-[#991b1b]"
                            : "bg-teal-100 text-[#0f5156]"
                          : warn && count > 0
                          ? "bg-[#b91c1c] text-white"
                          : "bg-[#0c4a6e] text-white"
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </>
          ) : (
            <>
              {(
                [
                  [
                    "dispatches",
                    t.fieldDock.rescueTabs.dispatches,
                    rescueDispatches.length,
                  ],
                  [
                    "high_risk",
                    t.fieldDock.rescueTabs.highRiskZones,
                    highRiskZones.length,
                  ],
                  [
                    "advisories",
                    t.fieldDock.rescueTabs.advisories,
                    advisories.length,
                  ],
                ] as const
              ).map(([key, label, count]) => {
                const active = rescueTab === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      setRescueTab(key);
                      setExpanded(true);
                    }}
                    className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-1 text-[11px] font-semibold transition xl:px-2.5 ${
                      active
                        ? "bg-white text-[#0c4a6e] shadow-xs"
                        : "bg-[#083344] text-cyan-100 hover:bg-[#0e7490]"
                    }`}
                  >
                    <span>{label}</span>
                    <span
                      className={`rounded-full px-1.5 py-0 text-[11px] font-bold tabular-nums ${
                        active
                          ? "bg-teal-100 text-[#0f5156]"
                          : "bg-[#0c4a6e] text-white"
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </>
          )}
        </div>

        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="ml-1 shrink-0 whitespace-nowrap flex items-center gap-1 rounded-lg bg-[#083344] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#0e7490]"
        >
          {expanded ? (
            <>
              <ChevronDown className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">
                {t.fieldDock.collapseDock}
              </span>
            </>
          ) : (
            <>
              <ChevronUp className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{t.fieldDock.expandDock}</span>
            </>
          )}
        </button>
        </div>
      </div>

      {/* Scrollable Bottom Work-Order Body */}
      {expanded && (
        <div className="hud-scroll flex-1 overflow-y-auto p-3 md:px-4">
          {/* ===================== FIELD VERIFIER WORKSPACE ===================== */}
          {isVerifier && verifierTab !== "broadcast" && (
            <>
              {verifierVisiblePois.length === 0 ? (
                <div className="flex h-full items-center justify-center rounded-xl bg-white p-6 text-xs text-slate-600 shadow-xs">
                  {t.fieldDock.emptyBucket}
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                  {verifierVisiblePois.map((poi) => {
                    const selected = poi.id === selectedPoiId;
                    const authStatus =
                      poi.verification?.authenticity_status || "needs_review";
                    const verdictLabel =
                      t.fieldDock.aiVerdicts[
                        authStatus as keyof typeof t.fieldDock.aiVerdicts
                      ] || t.fieldDock.aiVerdicts.needs_review;
                    const verdictCls =
                      VERDICT_BADGE_CLS[authStatus] ||
                      "bg-amber-100 text-[#92400e]";
                    const cred = poi.verification?.credibility_score ?? 60;
                    const aiSummary =
                      lang === "zh"
                        ? poi.verification?.summary_zh
                        : poi.verification?.summary_en;

                    return (
                      <article
                        key={poi.id}
                        className={`flex flex-col justify-between rounded-xl bg-white p-3.5 shadow-xs transition ${
                          selected
                            ? "ring-2 ring-[#0e7490]"
                            : "hover:shadow-sm"
                        }`}
                      >
                        <div>
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <div className="flex flex-wrap items-center gap-1">
                              <span
                                className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-bold ${verdictCls}`}
                              >
                                <Sparkles className="h-3 w-3" />
                                <span>{verdictLabel}</span>
                              </span>
                              {poi.report_track === "sos_emergency" && (
                                <span className="inline-flex items-center gap-1 rounded-md bg-[#b91c1c] px-2 py-0.5 text-[10px] font-bold text-white">
                                  <Siren className="h-3 w-3" />
                                  <span>{t.v02.sosBadge}</span>
                                </span>
                              )}
                              {(poi.report_count ?? 1) > 1 && (
                                <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-700 tabular-nums">
                                  {t.v02.clusterBadgePrefix}
                                  {poi.report_count}{" "}
                                  {t.v02.clusterBadgeSuffix}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2 font-mono text-[11px] font-bold text-slate-700 tabular-nums">
                              <span>
                                {t.workbench.credibility}: {cred}/100
                              </span>
                              <span>·</span>
                              <span className="text-[#0c4a6e]">
                                {poi.verification?.estimated_depth_cm ??
                                  poi.reported_depth_cm}
                                cm
                              </span>
                            </div>
                          </div>

                          <h3 className="mt-2 line-clamp-1 text-sm font-bold text-slate-900">
                            {getPoiTitle(poi, lang)}
                          </h3>
                          <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-slate-600">
                            {aiSummary || getPoiDesc(poi, lang)}
                          </p>
                        </div>

                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {poi.status === "pending_review" && (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    onReviewAction(poi, "verified")
                                  }
                                  className="inline-flex items-center gap-1 rounded-lg bg-[#0e7490] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#0c4a6e]"
                                >
                                  <CheckCircle2 className="h-3 w-3" />
                                  <span>{t.fieldDock.quickVerify}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    onReviewAction(poi, "rejected")
                                  }
                                  className="inline-flex items-center gap-1 rounded-lg bg-[#b91c1c] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-red-800"
                                >
                                  <XCircle className="h-3 w-3" />
                                  <span>{t.fieldDock.quickReject}</span>
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() => onRetriage(poi.id)}
                              className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-800 hover:bg-slate-200"
                            >
                              <RefreshCw className="h-3 w-3" />
                              <span>{t.workbench.retriageBtn}</span>
                            </button>
                          </div>

                          <button
                            type="button"
                            onClick={() => onSelectPoi(poi)}
                            className="text-[11px] font-bold text-[#0c4a6e] hover:underline"
                          >
                            {t.fieldDock.quickInspect}
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {/* ===================== RESCUE UNIT WORKSPACE ===================== */}
          {!isVerifier && rescueTab === "dispatches" && (
            <>
              {rescueDispatches.length === 0 ? (
                <div className="flex h-full items-center justify-center rounded-xl bg-white p-6 text-xs text-slate-600 shadow-xs">
                  {t.fieldDock.emptyDispatches}
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                  {rescueDispatches.map((poi) => {
                    const isResponding = poi.status === "responding";
                    const selected = poi.id === selectedPoiId;
                    const zoneLabel = poi.risk_zone_id
                      ? lang === "zh"
                        ? poi.risk_zone_name_zh
                        : poi.risk_zone_name_en
                      : t.fieldDock.citywideOption;
                    return (
                      <article
                        key={poi.id}
                        className={`flex flex-col justify-between rounded-xl bg-white p-3.5 shadow-xs transition ${
                          selected ? "ring-2 ring-[#0e7490]" : "hover:shadow-sm"
                        }`}
                      >
                        <div
                          role="button"
                          tabIndex={0}
                          onClick={() => onSelectPoi(poi)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              onSelectPoi(poi);
                            }
                          }}
                          className="cursor-pointer"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <div className="flex flex-wrap items-center gap-1">
                              <span
                                className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-bold ${
                                  isResponding
                                    ? "bg-sky-100 text-[#0c4a6e]"
                                    : "bg-rose-100 text-[#991b1b]"
                                }`}
                              >
                                <Droplets className="h-3 w-3" />
                                <span>
                                  {isResponding
                                    ? t.fieldDock.crewOnSite
                                    : t.fieldDock.awaitingRescue}
                                </span>
                              </span>
                              {poi.report_track === "sos_emergency" && (
                                <span className="inline-flex items-center gap-1 rounded-md bg-[#b91c1c] px-2 py-0.5 text-[10px] font-bold text-white">
                                  <Siren className="h-3 w-3" />
                                  <span>{t.v02.sosBadge}</span>
                                </span>
                              )}
                              {(poi.report_count ?? 1) > 1 && (
                                <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-700 tabular-nums">
                                  {t.v02.clusterBadgePrefix}
                                  {poi.report_count}{" "}
                                  {t.v02.clusterBadgeSuffix}
                                </span>
                              )}
                            </div>
                            <span className="font-mono text-[11px] font-bold text-slate-800 tabular-nums">
                              P{poi.priority_score} ·{" "}
                              {poi.verification?.estimated_depth_cm ??
                                poi.reported_depth_cm}
                              cm
                            </span>
                          </div>

                          <h3 className="mt-2 line-clamp-1 text-sm font-bold text-slate-900">
                            {getPoiTitle(poi, lang)}
                          </h3>
                          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                            <span>{zoneLabel}</span>
                            {poi.sos_contact_masked && (
                              <>
                                <span>·</span>
                                <span className="inline-flex items-center gap-1 font-mono font-bold text-[#b91c1c]">
                                  <PhoneCall className="h-3 w-3" />
                                  <span>{poi.sos_contact_masked}</span>
                                </span>
                              </>
                            )}
                            {poi.assigned_unit && (
                              <>
                                <span>·</span>
                                <span className="font-semibold text-[#0c4a6e]">
                                  {getPoiUnit(poi, lang)}
                                </span>
                              </>
                            )}
                          </div>
                        </div>

                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {!isResponding ? (
                              <button
                                type="button"
                                onClick={() =>
                                  onReviewAction(
                                    poi,
                                    "responding",
                                    rescueTeamName.trim() || t.v021.defaultRescueUnit
                                  )
                                }
                                className="inline-flex items-center gap-1 rounded-lg bg-[#0c4a6e] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#0e7490]"
                              >
                                <LifeBuoy className="h-3 w-3" />
                                <span>{t.workbench.actions.claim}</span>
                              </button>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => onReviewAction(poi, "resolved")}
                                  className="inline-flex items-center gap-1 rounded-lg bg-[#15803d] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-800"
                                >
                                  <CheckCircle2 className="h-3 w-3" />
                                  <span>{t.workbench.actions.resolve}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    onReviewAction(
                                      poi,
                                      "verified",
                                      "",
                                      "Released back to rescue dispatch pool"
                                    )
                                  }
                                  className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-800 hover:bg-slate-200"
                                >
                                  <RotateCcw className="h-3 w-3" />
                                  <span>{t.v02.releasePoolBtn}</span>
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                const depth =
                                  poi.verification?.estimated_depth_cm ??
                                  poi.reported_depth_cm;
                                const autoSev: AdvisorySeverity =
                                  poi.report_track === "sos_emergency" || depth >= 50
                                    ? "evacuate"
                                    : depth >= 35
                                    ? "warning"
                                    : "detour";
                                handleOpenNotifyForZone(
                                  poi.risk_zone_id,
                                  getPoiTitle(poi, lang),
                                  poi.id,
                                  autoSev
                                );
                              }}
                              className="inline-flex items-center gap-1 rounded-lg bg-amber-100 px-2.5 py-1 text-[11px] font-bold text-[#92400e] hover:bg-amber-200"
                            >
                              <Megaphone className="h-3 w-3" />
                              <span>{t.fieldDock.notifyResidents}</span>
                            </button>
                          </div>

                          <button
                            type="button"
                            onClick={() => onSelectPoi(poi)}
                            className="text-[11px] font-bold text-[#0c4a6e] hover:underline"
                          >
                            {t.fieldDock.locateSite}
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {!isVerifier && rescueTab === "high_risk" && (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
              {highRiskZones.map((feat) => {
                const p = feat.properties || {};
                const zoneId = String(p.zone_id || "");
                const zName =
                  lang === "zh"
                    ? String(p.name_zh || p.name_en)
                    : String(p.name_en || p.name_zh);
                const tier = String(p.risk_tier || p.risk_level || "high");
                const activeInZone = rescueDispatches.filter(
                  (d) => d.risk_zone_id === zoneId
                ).length;

                return (
                  <article
                    key={zoneId}
                    className="flex flex-col justify-between rounded-xl bg-white p-3.5 shadow-xs"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-bold ${
                            tier === "very_high"
                              ? "bg-rose-100 text-[#991b1b]"
                              : "bg-amber-100 text-[#92400e]"
                          }`}
                        >
                          <AlertTriangle className="h-3 w-3" />
                          <span>
                            {t.riskTiers[tier as keyof typeof t.riskTiers] ||
                              tier}
                          </span>
                        </span>
                        <span className="font-mono text-[11px] font-semibold text-slate-600 tabular-nums">
                          {t.v021.twiLabel} {p.twi_score ?? "-"} ·{" "}
                          {t.v021.hazardLabel} {p.hazard_score ?? "-"}
                        </span>
                      </div>

                      <h3 className="mt-2 text-sm font-bold text-slate-900">
                        {zName}
                      </h3>
                      <div className="mt-1.5 flex items-center gap-4 text-xs text-slate-600 tabular-nums">
                        <span>
                          {t.fieldDock.householdsLabel}:{" "}
                          <strong className="font-mono text-slate-900">
                            {Number(
                              p.exposed_households || 0
                            ).toLocaleString()}
                          </strong>
                        </span>
                        <span>
                          {t.fieldDock.activeIncidentsLabel}:{" "}
                          <strong className="font-mono text-[#b91c1c]">
                            {activeInZone}
                          </strong>
                        </span>
                      </div>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2.5">
                      <button
                        type="button"
                        onClick={() => onFocusZone(zoneId)}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#0c4a6e] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#0e7490]"
                      >
                        <MapPin className="h-3 w-3" />
                        <span>{t.fieldDock.focusBasin}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleOpenNotifyForZone(
                            zoneId,
                            zName,
                            null,
                            tier === "very_high" ? "evacuate" : "warning"
                          )
                        }
                        className="inline-flex items-center gap-1 rounded-lg bg-amber-100 px-2.5 py-1 text-[11px] font-bold text-[#92400e] hover:bg-amber-200"
                      >
                        <Megaphone className="h-3 w-3" />
                        <span>{t.fieldDock.notifyResidents}</span>
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {((!isVerifier && rescueTab === "advisories") ||
            (isVerifier && verifierTab === "broadcast")) && (() => {
            const activeSource: AdvisorySourceRole = isVerifier
              ? "field_verifier"
              : "rescue_unit";
            const activeTitleVal = lang === "zh" ? titleZh : titleEn;
            const activeMsgVal = lang === "zh" ? messageZh : messageEn;
            const teamValue = isVerifier ? verifierUnitName : rescueTeamName;
            return (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                <form
                  onSubmit={(e) => handleSubmitAdvisory(e, activeSource)}
                  className="rounded-xl bg-white p-2.5 shadow-xs lg:col-span-6"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-[#0c4a6e]">
                      <Megaphone className="h-4 w-4 shrink-0" />
                      <span>
                        {isVerifier
                          ? t.fieldDock.verifierBroadcastTitle
                          : t.fieldDock.advisoryFormTitle}
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={draftingAdvisory}
                      onClick={() => handleAiDraft(activeSource)}
                      className="inline-flex items-center gap-1 rounded-lg bg-amber-100 px-2.5 py-1 text-[11px] font-bold text-[#92400e] hover:bg-amber-200 disabled:opacity-60"
                    >
                      <Sparkles className="h-3 w-3" />
                      <span>
                        {draftingAdvisory
                          ? t.govAnnouncements.drafting
                          : t.fieldDock.aiDraftShort}
                      </span>
                    </button>
                  </div>

                  <div className="mt-1.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700">
                        {t.fieldDock.targetZoneLabel}
                      </label>
                      <select
                        value={advisoryZoneId}
                        onChange={(e) => setAdvisoryZoneId(e.target.value)}
                        className="mt-0.5 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-base text-slate-900 md:text-xs"
                      >
                        <option value="">{t.fieldDock.citywideOption}</option>
                        {cityConfig.risk_zones.features.map((f) => {
                          const zId = String(f.properties?.zone_id || "");
                          const zName =
                            lang === "zh"
                              ? String(
                                  f.properties?.name_zh || f.properties?.name_en
                                )
                              : String(
                                  f.properties?.name_en || f.properties?.name_zh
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
                      <label className="block text-[11px] font-semibold text-slate-700">
                        {t.v021.issuingUnitLabel}
                      </label>
                      <input
                        type="text"
                        value={teamValue}
                        onChange={(e) =>
                          isVerifier
                            ? setVerifierUnitName(e.target.value)
                            : setRescueTeamName(e.target.value)
                        }
                        placeholder={
                          isVerifier
                            ? t.v021.defaultVerifierUnit
                            : t.v021.defaultRescueUnit
                        }
                        className="mt-0.5 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-base text-slate-900 placeholder:text-slate-500 md:text-xs"
                      />
                    </div>
                  </div>

                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-semibold text-slate-700">
                      {t.fieldDock.severityLabel}:
                    </span>
                    {(["detour", "warning", "evacuate"] as const).map((sev) => (
                      <button
                        key={sev}
                        type="button"
                        onClick={() => setAdvisorySeverity(sev)}
                        className={`rounded-lg px-2 py-0.5 text-[11px] font-semibold transition ${
                          advisorySeverity === sev
                            ? "bg-[#0c4a6e] text-white"
                            : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                        }`}
                      >
                        {t.fieldDock.severities[sev]}
                      </button>
                    ))}
                  </div>

                  <div className="mt-1.5 grid grid-cols-1 gap-1.5">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700">
                        {t.fieldDock.advisoryTitleLabel}
                      </label>
                      <input
                        type="text"
                        required
                        value={activeTitleVal}
                        onChange={(e) =>
                          lang === "zh"
                            ? setTitleZh(e.target.value)
                            : setTitleEn(e.target.value)
                        }
                        placeholder={t.fieldDock.advisoryTitlePlaceholder}
                        className="mt-0.5 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-base text-slate-900 placeholder:text-slate-500 md:text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700">
                        {t.fieldDock.advisoryMessageLabel}
                      </label>
                      <textarea
                        rows={2}
                        required
                        value={activeMsgVal}
                        onChange={(e) =>
                          lang === "zh"
                            ? setMessageZh(e.target.value)
                            : setMessageEn(e.target.value)
                        }
                        placeholder={t.fieldDock.advisoryMessagePlaceholder}
                        className="mt-0.5 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-base text-slate-900 placeholder:text-slate-500 md:text-xs"
                      />
                    </div>
                  </div>

                  <div className="mt-1.5 flex justify-end">
                    <button
                      type="submit"
                      disabled={sendingAdvisory}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#0e7490] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0c4a6e] disabled:opacity-60"
                    >
                      <Radio className="h-3.5 w-3.5" />
                      <span>
                        {sendingAdvisory
                          ? t.fieldDock.broadcasting
                          : t.fieldDock.broadcastBtn}
                      </span>
                    </button>
                  </div>
                </form>

                <div className="space-y-2 lg:col-span-6">
                  <div className="text-xs font-bold text-slate-700">
                    {t.fieldDock.recentAdvisories} ({advisories.length})
                  </div>
                  {advisories.map((adv) => {
                    const dispTitle =
                      lang === "zh"
                        ? adv.title_zh || adv.title
                        : adv.title_en || adv.title;
                    const dispMsg =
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
                        className="rounded-xl bg-white p-3 shadow-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${
                                SOURCE_BADGE_CLS[adv.source_role] ||
                                "bg-[#0c4a6e] text-white"
                              }`}
                            >
                              {srcLabel}
                            </span>
                            <span
                              className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${
                                SEVERITY_BADGE_CLS[adv.severity] ||
                                "bg-sky-100 text-[#0c4a6e]"
                              }`}
                            >
                              {t.fieldDock.severities[adv.severity] ||
                                adv.severity}
                            </span>
                          </div>
                          <span className="text-[11px] text-slate-600">
                            {adv.zone_id
                              ? lang === "zh"
                                ? adv.zone_name_zh
                                : adv.zone_name_en
                              : t.fieldDock.citywideOption}{" "}
                            · {getAdvisoryUnit(adv, lang)}
                          </span>
                        </div>
                        <h4 className="mt-1.5 text-xs font-bold text-slate-900">
                          {dispTitle}
                        </h4>
                        <p className="mt-0.5 text-xs leading-relaxed text-slate-600">
                          {dispMsg}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })()}
        </div>
      )}
    </section>
  );
}
